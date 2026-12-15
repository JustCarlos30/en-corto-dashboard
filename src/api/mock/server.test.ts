import { afterEach, describe, expect, it } from "vitest";
import { shiftDay, todayMx } from "../../lib/format";
import { chargeStep, mxInstant, remindStep } from "../../lib/planSteps";
import { DEMO_CODE, DEMO_PHONE } from "./seed";
import { createMockBackend, type MockBackend } from "./server";

const BASE = "https://api.test/v1";
let backend: MockBackend | null = null;

afterEach(() => {
  backend?.stop();
  backend = null;
});

async function signIn(options: Parameters<typeof createMockBackend>[0] = {}) {
  backend = createMockBackend({ payEveryMs: 0, replyDelayMs: 0, ...options });
  const b = backend;
  await b.fetch(`${BASE}/auth/otp`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ phone: DEMO_PHONE }),
  });
  const login = await b.fetch(`${BASE}/auth/otp/verify`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ phone: DEMO_PHONE, code: DEMO_CODE }),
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

const ANA = "5598765432";
const TONO = "5501928374"; // sin permiso de cobros
const tomorrow = () => mxInstant(shiftDay(todayMx(), 1), "10:00");
const chargeFor = (phone = ANA) =>
  chargeStep({
    command: "Cobrar",
    phone,
    amountMinor: 55_000,
    appointmentAt: tomorrow(),
    concept: "Consulta",
  });

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("simulador: contrato final", () => {
  it("aprobar, rechazar y reemplazar un plan publican plan.updated", async () => {
    const { b, req } = await signIn();
    const make = async () =>
      (await (
        await req("/plans", {
          method: "POST",
          body: { steps: [chargeFor()] },
        })
      ).json()) as { id: string };
    const first = await make();
    const second = await make();
    expect(b.events()).toContainEqual({
      type: "plan.updated",
      data: { planId: first.id, status: "expired" },
    });
    expect(
      (await req(`/plans/${second.id}/approve`, { method: "POST", body: {} }))
        .status,
    ).toBe(200);
    expect(b.events()).toContainEqual({
      type: "plan.updated",
      data: { planId: second.id, status: "done" },
    });
    const third = await make();
    expect(
      (await req(`/plans/${third.id}/reject`, { method: "POST" })).status,
    ).toBe(204);
    expect(b.events()).toContainEqual({
      type: "plan.updated",
      data: { planId: third.id, status: "rejected" },
    });
  });

  it("con el worker lento: cancelar responde 202 y llega charge.updated", async () => {
    const { b, req } = await signIn({ workerMs: 20 });
    const { items } = (await (await req("/charges?status=pending")).json()) as {
      items: Array<{ id: string }>;
    };
    const id = items[0]?.id ?? "";
    const res = await req(`/charges/${id}/cancel`, { method: "POST" });
    expect(res.status).toBe(202);
    expect(((await res.json()) as { status: string }).status).toBe("pending");
    await wait(40);
    const after = (await (await req(`/charges/${id}`)).json()) as {
      status: string;
    };
    expect(after.status).toBe("cancelled");
    expect(b.events()).toContainEqual({
      type: "charge.updated",
      data: { chargeId: id, status: "cancelled" },
    });
  });

  it("con el worker lento: el plan aprobado sigue pending hasta plan.updated", async () => {
    const { b, req } = await signIn({ workerMs: 20 });
    const plan = (await (
      await req("/plans", {
        method: "POST",
        body: { steps: [chargeFor()] },
      })
    ).json()) as { id: string };
    const r = (await (
      await req(`/plans/${plan.id}/approve`, { method: "POST", body: {} })
    ).json()) as { plan: { status: string } };
    expect(r.plan.status).toBe("pending");
    await wait(40);
    expect(b.events()).toContainEqual({
      type: "plan.updated",
      data: { planId: plan.id, status: "done" },
    });
  });

  it("un solo id de paciente (publicId), el mismo en Charge", async () => {
    const { req } = await signIn();
    const patients = (await (await req("/patients")).json()) as {
      items: Array<{ id: string }>;
    };
    expect(patients.items.every((p) => /^[0-9a-f]{24}$/.test(p.id))).toBe(true);
    const ids = new Set(patients.items.map((p) => p.id));
    const charges = (await (await req("/charges")).json()) as {
      items: Array<{ patient: { id: string | null } }>;
    };
    expect(
      charges.items.every(
        (c) => c.patient.id !== null && ids.has(c.patient.id),
      ),
    ).toBe(true);
  });
});

describe("simulador: POST /plans desde formularios", () => {
  type Req = Awaited<ReturnType<typeof signIn>>["req"];
  const post = (req: Req, steps: string[]) =>
    req("/plans", { method: "POST", body: { steps } });

  it("rechaza con 422 un paso que el servidor no entiende", async () => {
    const { req } = await signIn();
    const res = await post(req, ["Reagendar a Ana al viernes"]);
    expect(res.status).toBe(422);
    expect(
      ((await res.json()) as { error: { message: string } }).error.message,
    ).toContain("Paso 1");
  });

  it("no prepara cobros a quien no dio permiso ni a quien no existe", async () => {
    const { req } = await signIn();
    expect((await post(req, [chargeFor(TONO)])).status).toBe(422);
    expect((await post(req, [chargeFor("5500000000")])).status).toBe(422);
  });

  it("aprobar un cobro nuevo crea el cobro y el banco lo confirma", async () => {
    const { b, req } = await signIn({ payEveryMs: 20 });
    const plan = (await (await post(req, [chargeFor()])).json()) as {
      id: string;
      steps: Array<{ kind: string }>;
    };
    expect(plan.steps[0]?.kind).toBe("chargeNew");
    // Proponer no crea ningún cobro: eso pasa al aprobar.
    const before = (await (await req("/charges")).json()) as {
      items: unknown[];
    };
    await req(`/plans/${plan.id}/approve`, { method: "POST", body: {} });
    const after = (await (await req("/charges")).json()) as {
      items: Array<{ id: string; status: string; concept: string }>;
    };
    expect(after.items.length).toBe(before.items.length + 1);
    await wait(120);
    const created = (await (await req("/charges")).json()) as {
      items: Array<{ status: string; appointmentAt: string }>;
    };
    const mine = created.items.find((c) => c.appointmentAt === tomorrow());
    expect(mine?.status).toBe("verified");
    expect(b.events()).toContainEqual(
      expect.objectContaining({ type: "payment.verified" }),
    );
  });

  it("recordatorio: exige hora futura y una cita que exista", async () => {
    const { req } = await signIn();
    const pending = (await (await req("/charges?status=pending")).json()) as {
      items: Array<{ id: string }>;
    };
    const id = pending.items[0]?.id ?? "";
    const past = remindStep(id, "2020-01-01T10:00:00-06:00");
    expect((await post(req, [past])).status).toBe(422);
    expect((await post(req, [remindStep("nope", tomorrow())])).status).toBe(
      422,
    );
    expect((await post(req, [remindStep(id, tomorrow())])).status).toBe(201);
  });

  it("asistencia: al aprobar queda marcada en la cita", async () => {
    const { req } = await signIn();
    const list = (await (await req("/charges?status=pending")).json()) as {
      items: Array<{ id: string }>;
    };
    const id = list.items[0]?.id ?? "";
    const plan = (await (
      await post(req, [`Asistencia ${id} | falto`])
    ).json()) as { id: string };
    await req(`/plans/${plan.id}/approve`, { method: "POST", body: {} });
    const charge = (await (await req(`/charges/${id}`)).json()) as {
      attendance: string;
    };
    expect(charge.attendance).toBe("missed");
  });
});

describe("simulador: sesión del panel (cookie)", () => {
  it("POST /auth/logout fuera de /v1 cierra la sesión del panel", async () => {
    const { b } = await signIn();
    const res = await b.fetch("https://api.test/auth/logout", {
      method: "POST",
    });
    expect(res.status).toBe(200);
    expect(b.cookieLogouts()).toBe(1);
  });
});
