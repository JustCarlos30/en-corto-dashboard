import { afterEach, describe, expect, it } from "vitest";
import { DEMO_CODE, DEMO_PHONE } from "./seed";
import { createMockBackend, type MockBackend } from "./server";

const BASE = "https://api.test/v1";
let backend: MockBackend | null = null;
afterEach(() => {
  backend?.stop();
  backend = null;
});

type Init = { method?: string; body?: unknown };

async function signInAs(
  phone: string,
  options: Parameters<typeof createMockBackend>[0] = {},
) {
  backend = createMockBackend({ payEveryMs: 0, replyDelayMs: 0, ...options });
  const b = backend;
  const post = (path: string, body: unknown) =>
    b.fetch(`${BASE}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  await post("/auth/otp", { phone });
  const login = await post("/auth/otp/verify", { phone, code: DEMO_CODE });
  const { accessToken } = (await login.json()) as { accessToken: string };
  const req = (path: string, init: Init = {}) =>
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

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Reply {
  text: string;
  planId?: string;
}

async function say(
  req: Awaited<ReturnType<typeof signInAs>>["req"],
  text: string,
): Promise<Reply> {
  await req("/chat/messages", {
    method: "POST",
    body: { text, clientId: `${Math.random()}` },
  });
  await wait(15);
  const page = (await (await req("/chat/messages?limit=1")).json()) as {
    items: Reply[];
  };
  return page.items[0] as Reply;
}

describe("asistente del simulador: los guiones de la landing", () => {
  it("«Cobra mis citas de hoy» no le cobra otra vez a quien ya pagó", async () => {
    const { req } = await signInAs(DEMO_PHONE);
    const reply = await say(req, "Cobra mis citas de hoy");
    expect(reply.planId).toBeUndefined();
    expect(reply.text).toMatch(/Hoy tienes 12 citas/);
    expect(reply.text).toMatch(/11 pagaron/);
    expect(reply.text).toMatch(/falta Luis Peña/);
    expect(reply.text).toMatch(/No cobro dos veces/);
  });

  it("«Recuérdale a Luis» pregunta cuál: hay dos Luis", async () => {
    const { req } = await signInAs(DEMO_PHONE);
    const reply = await say(req, "Recuérdale a Luis");
    expect(reply.planId).toBeUndefined();
    expect(reply.text).toMatch(/¿Cuál Luis\? Tienes dos/);
    expect(reply.text).toMatch(/Luis Peña \(hoy 13:00\)/);
    expect(reply.text).toMatch(/Luis Ramírez \(sin cita hoy\)/);
  });

  it("«Recuérdale a Luis Peña» propone un solo recordatorio, a él", async () => {
    const { req } = await signInAs(DEMO_PHONE);
    const reply = await say(req, "Recuérdale a Luis Peña");
    const plan = (await (await req(`/plans/${reply.planId}`)).json()) as {
      steps: Array<{ kind: string; summary: string }>;
    };
    expect(plan.steps).toHaveLength(1);
    expect(plan.steps[0]?.kind).toBe("remind");
    expect(plan.steps[0]?.summary).toMatch(/Luis Peña/);
  });

  it("«Sí, recuérdale» le escribe solo a quien falta", async () => {
    const { req } = await signInAs(DEMO_PHONE);
    const reply = await say(req, "Sí, recuérdale");
    const plan = (await (await req(`/plans/${reply.planId}`)).json()) as {
      steps: unknown[];
    };
    expect(plan.steps).toHaveLength(1);
  });

  it("«Recuerda que…» propone guardar y, al aprobar, aparece en la memoria", async () => {
    const { req } = await signInAs(DEMO_PHONE);
    const reply = await say(req, "Recuerda que el anticipo siempre es de $200");
    const plan = (await (await req(`/plans/${reply.planId}`)).json()) as {
      steps: Array<{ kind: string; summary: string }>;
    };
    expect(plan.steps.map((s) => s.kind)).toEqual(["remember"]);
    const before = (await (await req("/memory")).json()) as {
      items: unknown[];
    };
    await req(`/plans/${reply.planId}/approve`, { method: "POST", body: {} });
    const after = (await (await req("/memory")).json()) as {
      items: Array<{ subject: string; fact: string }>;
    };
    expect(after.items).toHaveLength(before.items.length + 1);
    expect(after.items[0]).toMatchObject({
      subject: "Consultorio",
      fact: "El anticipo siempre es de $200.",
    });
  });

  it("aprobar el recordatorio hace que Luis pague y cierre el día en 12 de 12", async () => {
    const { b, req } = await signInAs(DEMO_PHONE, { payEveryMs: 20 });
    const reply = await say(req, "Sí, recuérdale");
    await req(`/plans/${reply.planId}/approve`, { method: "POST", body: {} });
    await wait(6000);
    expect(b.events().some((e) => e.type === "payment.verified")).toBe(true);
  }, 15_000);
});

describe("el banco del simulador", () => {
  it("no confirma pagos que ella no aprobó en esta sesión", async () => {
    const { b } = await signInAs(DEMO_PHONE, { payEveryMs: 20 });
    await wait(150);
    expect(b.events().some((e) => e.type === "payment.verified")).toBe(false);
  });
});

describe("cuentas nuevas", () => {
  it("empiezan vacías: sin pacientes, cobros, planes ni memoria", async () => {
    backend = createMockBackend({ payEveryMs: 0, replyDelayMs: 0 });
    const b = backend;
    const phone = "5555019999";
    const post = (
      path: string,
      body: unknown,
      token?: string,
      method = "POST",
    ) =>
      b.fetch(`${BASE}${path}`, {
        method,
        headers: {
          "content-type": "application/json",
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(body),
      });
    await post("/auth/otp", { phone });
    const login = await post("/auth/otp/verify", { phone, code: DEMO_CODE });
    const { accessToken } = (await login.json()) as { accessToken: string };
    await post(
      "/signup/draft",
      {
        name: "Ana Nueva",
        clinic: "Consultorio Nuevo",
        priceMinor: 60_000,
        depositMinor: 0,
        clabe: "032180000118359719",
        holder: "Ana Nueva Soto",
      },
      accessToken,
      "PUT",
    );
    expect((await post("/signup/confirm", {}, accessToken)).status).toBe(200);
    const get = async (path: string) =>
      (await (
        await b.fetch(`${BASE}${path}`, {
          headers: { authorization: `Bearer ${accessToken}` },
        })
      ).json()) as { items: unknown[] };
    for (const path of [
      "/patients",
      "/charges",
      "/plans?status=pending",
      "/memory",
      "/chat/messages",
    ])
      expect((await get(path)).items, path).toEqual([]);
  });
});

describe("asistente del simulador: el alma del equipo", () => {
  it("«Escríbele a Luis Peña» redacta con el trato que eligió la operadora", async () => {
    const { req } = await signInAs(DEMO_PHONE);
    const tu = await say(req, "Escríbele a Luis Peña");
    expect(tu.planId).toBeDefined();
    expect(tu.text).toMatch(/de tú/);
    const plan = (await (await req(`/plans/${tu.planId}`)).json()) as {
      steps: Array<{ summary: string }>;
    };
    expect(plan.steps[0]?.summary).toMatch(/Te escribo.*tu cita/);

    await req("/soul", {
      method: "PUT",
      body: {
        voice: "formal",
        treatment: "usted",
        introduction: "",
        rules: "",
      },
    });
    const usted = await say(req, "Escríbele a Luis Peña");
    expect(usted.text).toMatch(/de usted/);
    const plan2 = (await (await req(`/plans/${usted.planId}`)).json()) as {
      steps: Array<{ summary: string }>;
    };
    expect(plan2.steps[0]?.summary).toMatch(/Le escribo.*su cita/);
  });
});
