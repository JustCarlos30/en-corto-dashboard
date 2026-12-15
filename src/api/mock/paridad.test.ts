// Paridad con el backend del 15 de diciembre (D24, D26, D27, D29): cancelar
// sin pagar, el paso `cancel`, el anticipo en porcentaje y `clientChannel`.
import { afterEach, describe, expect, it } from "vitest";
import { googleCodeFor, MOCK_GOOGLE_OPERATOR } from "../../auth/mockGoogle";
import { createMockBackend, type MockBackend } from "./server";

const BASE = "https://api.test/v1";
let backend: MockBackend | null = null;

afterEach(() => {
  backend?.stop();
  backend = null;
});

async function signIn(code = MOCK_GOOGLE_OPERATOR) {
  backend = createMockBackend({ payEveryMs: 0, replyDelayMs: 0 });
  const b = backend;
  const login = await b.fetch(`${BASE}/auth/google/exchange`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ code }),
  });
  const { accessToken } = (await login.json()) as { accessToken: string };
  const req = (path: string, init: { method?: string; body?: unknown } = {}) =>
    b.fetch(`${BASE}${path}`, {
      method: init.method ?? "GET",
      headers: {
        authorization: `Bearer ${accessToken}`,
        "content-type": "application/json",
      },
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    });
  return { b, req };
}

const message = async (res: Response) =>
  ((await res.json()) as { error: { message: string } }).error.message;

async function firstWith(
  req: Awaited<ReturnType<typeof signIn>>["req"],
  status: string,
) {
  const { items } = (await (
    await req(`/charges?status=${status}&limit=1`)
  ).json()) as { items: Array<{ id: string }> };
  return items[0]?.id ?? "";
}

describe("simulador: cancelar un cobro sin pagar (D24)", () => {
  it("cancela un pendiente y rechaza uno pagado con el motivo del servidor", async () => {
    const { req } = await signIn();
    const pending = await firstWith(req, "pending");
    const ok = await req(`/charges/${pending}/cancel`, { method: "POST" });
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as { status: string }).status).toBe("cancelled");
    const again = await req(`/charges/${pending}/cancel`, { method: "POST" });
    expect(again.status).toBe(409);
    expect(await message(again)).toBe("Ese cobro ya estaba cancelado.");
    const paid = await firstWith(req, "verified");
    const no = await req(`/charges/${paid}/cancel`, { method: "POST" });
    expect(no.status).toBe(409);
    expect(await message(no)).toBe(
      "Ese cobro ya se pagó; no se puede cancelar.",
    );
    expect((await req("/charges/nada/cancel", { method: "POST" })).status).toBe(
      404,
    );
  });

  it("«Cancelar <id>» propone un paso `cancel` que al aprobarse cancela", async () => {
    const { req } = await signIn();
    const pending = await firstWith(req, "pending");
    const res = await req("/plans", {
      method: "POST",
      body: { steps: [`Cancelar ${pending}`] },
    });
    expect(res.status).toBe(201);
    const plan = (await res.json()) as {
      id: string;
      steps: Array<{ kind: string; summary: string }>;
    };
    expect(plan.steps[0]?.kind).toBe("cancel");
    expect(plan.steps[0]?.summary).toMatch(/^🚫 Cancelar el cobro de/);
    await req(`/plans/${plan.id}/approve`, { method: "POST", body: {} });
    const after = (await (await req(`/charges/${pending}`)).json()) as {
      status: string;
    };
    expect(after.status).toBe("cancelled");
    const paid = await firstWith(req, "verified");
    const bad = await req("/plans", {
      method: "POST",
      body: { steps: [`Cancelar ${paid}`] },
    });
    expect(bad.status).toBe(422);
    expect(await message(bad)).toBe(
      "Paso 1: Ese cobro ya se pagó; no se puede cancelar.",
    );
  });
});

describe("simulador: el anticipo en porcentaje (D27) y clientChannel (D26)", () => {
  it("PATCH /me: el porcentaje apaga el fijo; los dos > 0 o fuera de rango dan 422", async () => {
    const { req } = await signIn();
    const me = (await (await req("/me")).json()) as {
      clientChannel: string;
      profile: { depositMinor: number; depositPercent: number };
    };
    expect(me.clientChannel).toBe("window");
    expect(me.profile).toMatchObject({
      depositMinor: 20_000,
      depositPercent: 0,
    });
    const both = await req("/me", {
      method: "PATCH",
      body: { depositMinor: 10_000, depositPercent: 30 },
    });
    expect(both.status).toBe(422);
    expect(await message(both)).toBe(
      "Elige un anticipo fijo o un porcentaje, no los dos.",
    );
    const big = await req("/me", {
      method: "PATCH",
      body: { depositPercent: 95 },
    });
    expect(await message(big)).toBe(
      "El anticipo en porcentaje debe ser un número entero de 0 a 90.",
    );
    const ok = (await (
      await req("/me", { method: "PATCH", body: { depositPercent: 30 } })
    ).json()) as { profile: { depositMinor: number; depositPercent: number } };
    expect(ok.profile).toMatchObject({ depositMinor: 0, depositPercent: 30 });
  });

  it("el alta guarda depositPercent y la cuenta nueva trae clientChannel", async () => {
    const { req } = await signIn(googleCodeFor("nueva-anticipo"));
    const draft = await req("/signup/draft", {
      method: "PUT",
      body: {
        name: "Ana Ruiz",
        clinic: "Consultorio Ruiz",
        priceMinor: 50_000,
        depositMinor: 0,
        depositPercent: 30,
        clabe: "032180000118359719",
        holder: "Ana Ruiz",
      },
    });
    expect(
      ((await draft.json()) as { draft: { depositPercent: number } }).draft
        .depositPercent,
    ).toBe(30);
    const me = (await (
      await req("/signup/confirm", { method: "POST" })
    ).json()) as { clientChannel: string; profile: { depositPercent: number } };
    expect(me.clientChannel).toBe("window");
    expect(me.profile.depositPercent).toBe(30);
  });

  it("«Cobrar … | anticipo 30%» lo calcula sobre ese cobro, redondeado al peso", async () => {
    const { req } = await signIn();
    const at = new Date(Date.now() + 2 * 86_400_000)
      .toISOString()
      .replace(/\.\d{3}Z$/, "Z");
    const res = await req("/plans", {
      method: "POST",
      body: {
        steps: [`Cobrar 5555010001 | 555 | ${at} | Consulta | anticipo 30%`],
      },
    });
    expect(res.status).toBe(201);
    const plan = (await res.json()) as { id: string };
    await req(`/plans/${plan.id}/approve`, { method: "POST", body: {} });
    const { items } = (await (await req("/charges?limit=100")).json()) as {
      items: Array<{
        depositMinor?: number;
        amountMinor: number;
        appointmentAt: string;
      }>;
    };
    const made = items.find((c) => c.appointmentAt === at);
    // 30 % de $555 = $166.50 → $167.
    expect(made?.depositMinor).toBe(16_700);
  });
});
