import { afterEach, describe, expect, it } from "vitest";
import { MOCK_GOOGLE_OPERATOR } from "../../auth/mockGoogle";
import { shiftDay, todayMx } from "../../lib/format";
import { chargeStep, mxInstant, remindStep } from "../../lib/planSteps";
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
  const login = await b.fetch(`${BASE}/auth/google/exchange`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ code: MOCK_GOOGLE_OPERATOR }),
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

const ANA = "5555010001";
const TONO = "5555010014"; // sin permiso de cobros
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

describe("simulador: planes en varios carriles", () => {
  it("el plan del paciente y el de la operadora conviven; uno nuevo solo reemplaza el suyo", async () => {
    const { b, req } = await signIn();
    const before = (await (await req("/plans?status=pending")).json()) as {
      items: Array<{ id: string; source: string }>;
    };
    expect(before.items.map((p) => p.source).sort()).toEqual([
      "assistant",
      "patient",
    ]);
    const made = (await (
      await req("/plans", { method: "POST", body: { steps: [chargeFor()] } })
    ).json()) as { id: string };
    const after = (await (await req("/plans?status=pending")).json()) as {
      items: Array<{ id: string; source: string }>;
    };
    // El asistente quedó reemplazado; el pedido del paciente sigue.
    expect(after.items.map((p) => p.source).sort()).toEqual(["app", "patient"]);
    expect(after.items.some((p) => p.id === made.id)).toBe(true);
    expect(
      b
        .events()
        .filter((e) => e.type === "plan.updated" && "status" in e.data)
        .map((e) => e.data),
    ).toContainEqual({ planId: "plan_1", status: "expired" });
  });

  it("aprobar uno reemplazado responde 409", async () => {
    const { req } = await signIn();
    await req("/plans", { method: "POST", body: { steps: [chargeFor()] } });
    const res = await req("/plans/plan_1/approve", {
      method: "POST",
      body: {},
    });
    expect(res.status).toBe(409);
    const ok = await req("/plans/plan_2/approve", { method: "POST", body: {} });
    expect(ok.status).toBe(200);
  });

  it("un pedido de cambio de cita que se rechaza avisa move_released", async () => {
    const { b, req } = await signIn();
    await req("/plans/plan_2/reject", { method: "POST" });
    expect(
      b
        .events()
        .some(
          (e) =>
            e.type === "patient.alert" &&
            "kind" in e.data &&
            e.data.kind === "move_released",
        ),
    ).toBe(true);
  });

  it("aprobar el cambio del paciente mueve la cita", async () => {
    const { req } = await signIn();
    const res = await req("/plans/plan_2/approve", {
      method: "POST",
      body: {},
    });
    const { plan } = (await res.json()) as {
      plan: { steps: Array<{ state: string }> };
    };
    expect(plan.steps[0]?.state).toBe("done");
  });
});

describe("simulador: Mover y Mensaje", () => {
  const post = (req: Awaited<ReturnType<typeof signIn>>["req"], step: string) =>
    req("/plans", { method: "POST", body: { steps: [step] } });
  const motive = async (res: Response) =>
    ((await res.json()) as { error: { message: string } }).error.message;

  it("Mover valida con los mismos motivos del servidor", async () => {
    const { req } = await signIn();
    const day = shiftDay(todayMx(), 3);
    const at = mxInstant(day, "12:00");
    // cob_1 es de hoy y está cerrada o pagada según el seed; cob_20+ no existe.
    expect(await motive(await post(req, `Mover cob_9999 | ${at}`))).toBe(
      "Paso 1: esa cita no existe o no es tuya.",
    );
    const today = (await (await req(`/agenda?day=${todayMx()}`)).json()) as {
      items: Array<{ id: string; patient: { alias: string } }>;
    };
    const open = today.items.find((c) => c.patient.alias === "Valeria Soto");
    expect(
      await motive(
        await post(req, `Mover ${open?.id} | 2020-01-01T10:00:00-06:00`),
      ),
    ).toBe("Paso 1: la nueva fecha de la cita ya pasó.");
    const week = (await (
      await req(`/charges?status=cancelled&limit=5`)
    ).json()) as { items: Array<{ id: string }> };
    const cancelled = week.items[0]?.id ?? "";
    expect(await motive(await post(req, `Mover ${cancelled} | ${at}`))).toBe(
      "Paso 1: esa cita está cancelada.",
    );
    const attended = (await (
      await req(
        `/charges?from=${shiftDay(todayMx(), -7)}&to=${shiftDay(todayMx(), -1)}&limit=100`,
      )
    ).json()) as { items: Array<{ id: string; attendance: string }> };
    const closed = attended.items.find((c) => c.attendance === "attended");
    expect(closed).toBeTruthy();
    expect(
      await motive(await post(req, `Mover ${closed?.id} | ${at}`)),
    ).toMatch(/^Paso 1: esa cita ya se cerró/);
  });

  it("Mover una cita abierta propone el paso y al aprobar cambia la fecha", async () => {
    const { b, req } = await signIn();
    const agenda = (await (await req(`/agenda?day=${todayMx()}`)).json()) as {
      items: Array<{ id: string; status: string; patient: { alias: string } }>;
    };
    const luis = agenda.items.find((c) => c.patient.alias === "Luis Peña");
    const at = mxInstant(shiftDay(todayMx(), 2), "12:00");
    const res = await post(req, `Mover ${luis?.id} | ${at}`);
    expect(res.status).toBe(201);
    const plan = (await res.json()) as {
      id: string;
      source: string;
      steps: Array<{ kind: string; summary: string }>;
    };
    expect(plan.source).toBe("app");
    expect(plan.steps[0]?.kind).toBe("move");
    // Luis escribió hace 2 h: se le avisa.
    const done = (await (
      await req(`/plans/${plan.id}/approve`, { method: "POST", body: {} })
    ).json()) as { plan: { steps: Array<{ state: string; result?: string }> } };
    expect(done.plan.steps[0]?.state).toBe("done");
    expect(done.plan.steps[0]?.result).toMatch(/le avisé por WhatsApp/);
    expect(b.events()).toContainEqual({
      type: "charge.updated",
      data: expect.objectContaining({ chargeId: luis?.id }),
    });
  });

  it("Mover una cita de un paciente sin ventana abierta avisa que hay que avisarle", async () => {
    const { req } = await signIn();
    const agenda = (await (await req(`/agenda?day=${todayMx()}`)).json()) as {
      items: Array<{ id: string; patient: { alias: string } }>;
    };
    const ricardo = agenda.items.find(
      (c) => c.patient.alias === "Valeria Soto",
    );
    const at = mxInstant(shiftDay(todayMx(), 2), "12:00");
    const plan = (await (
      await post(req, `Mover ${ricardo?.id} | ${at}`)
    ).json()) as {
      id: string;
    };
    const done = (await (
      await req(`/plans/${plan.id}/approve`, { method: "POST", body: {} })
    ).json()) as { plan: { steps: Array<{ state: string; result?: string }> } };
    expect(done.plan.steps[0]?.state).toBe("done");
    expect(done.plan.steps[0]?.result).toMatch(
      /⚠️ No le avisé a \*Valeria Soto\*/,
    );
    expect(done.plan.steps[0]?.result).toMatch(/Avísale tú del nuevo horario/);
  });

  it("Mensaje exige consentimiento, que no haya pedido BAJA y la ventana de 24 h", async () => {
    const { req } = await signIn();
    expect(await motive(await post(req, `Mensaje ${TONO} | Hola`))).toMatch(
      /^Paso 1: \*Toño Garza\* no ha dado su consentimiento/,
    );
    // Héctor Rangel pidió BAJA.
    expect(await motive(await post(req, "Mensaje 5555010011 | Hola"))).toMatch(
      /pidió BAJA/,
    );
    // Ana López no ha escrito: ventana cerrada.
    expect(await motive(await post(req, `Mensaje ${ANA} | Hola`))).toBe(
      "Paso 1: la ventana de 24 h de WhatsApp con *Ana López* está cerrada: solo se le puede escribir si te escribió en las últimas 24 h.",
    );
    // Teléfono desconocido y texto de más de 250 letras: formato inválido.
    expect(
      await motive(await post(req, `Mensaje 5500000000 | ${"a".repeat(251)}`)),
    ).toBe("Paso 1: formato inválido o paso no permitido.");
  });

  it("Mensaje a quien escribió hace poco se propone y se ejecuta", async () => {
    const { req } = await signIn();
    // Luis Peña escribió hace 2 h.
    const res = await post(
      req,
      "Mensaje 5555010007 | Hola Luis, ¿te queda bien a las 5?",
    );
    expect(res.status).toBe(201);
    const plan = (await res.json()) as {
      id: string;
      steps: Array<{ kind: string; summary: string }>;
    };
    expect(plan.steps[0]?.kind).toBe("message");
    expect(plan.steps[0]?.summary).toContain("Hola Luis");
    const done = (await (
      await req(`/plans/${plan.id}/approve`, { method: "POST", body: {} })
    ).json()) as { plan: { steps: Array<{ state: string; result?: string }> } };
    expect(done.plan.steps[0]?.state).toBe("done");
  });

  it("Mensaje: máximo 3 por plan", async () => {
    const { req } = await signIn();
    const res = await req("/plans", {
      method: "POST",
      body: {
        steps: [
          "Mensaje 5555010007 | a",
          "Mensaje 5555010010 | b",
          "Mensaje 5555010013 | c",
          "Mensaje 5555010001 | d",
        ],
      },
    });
    expect(res.status).toBe(422);
  });
});

describe("simulador: cuenta bancaria", () => {
  it("el registro rechazado se reintenta y termina activo, con bank.updated", async () => {
    const { b, req } = await signIn();
    b.settleBank("rechazada");
    const me = (await (await req("/me")).json()) as {
      bank: { status: string; message: string; canRetry: boolean };
    };
    expect(me.bank.status).toBe("rechazada");
    expect(me.bank.canRetry).toBe(true);
    expect(me.bank.message).toMatch(/CLABE/);
    expect(b.events()).toContainEqual({
      type: "bank.updated",
      data: { status: "rechazada" },
    });
    const retry = await req("/me/bank/retry", { method: "POST" });
    expect(retry.status).toBe(202);
    const after = (await retry.json()) as {
      bank: { status: string; canRetry: boolean };
    };
    expect(after.bank).toMatchObject({
      status: "por-registrar",
      canRetry: false,
    });
    // En fila: otro reintento responde 202 sin cambiar nada.
    expect((await req("/me/bank/retry", { method: "POST" })).status).toBe(202);
    b.settleBank("activa");
    expect((await req("/me/bank/retry", { method: "POST" })).status).toBe(409);
  });

  it("con el worker simulado, una cuenta nueva pasa por pendiente y se rechaza la primera vez", async () => {
    const { b, req } = await signIn({ bankMs: 10 });
    // La cuenta de demo cambia la CLABE y se activa sola.
    const patch = await req("/me", {
      method: "PATCH",
      body: { clabe: "032180000118359719" },
    });
    expect(
      ((await patch.json()) as { bank: { status: string } }).bank.status,
    ).toBe("por-registrar");
    await wait(80);
    const me = (await (await req("/me")).json()) as {
      bank: { status: string };
    };
    expect(me.bank.status).toBe("activa");
    expect(
      b
        .events()
        .filter((e) => e.type === "bank.updated")
        .map((e) => e.data),
    ).toEqual([{ status: "pendiente" }, { status: "activa" }]);
  });
});

describe("simulador: calendario con bearer", () => {
  const body = { return: "web" };
  const hashOf = (url: string) =>
    new URLSearchParams(new URL(url).hash.slice(1));

  it("connect devuelve url, binding y expiresAt; complete conecta una sola vez", async () => {
    const { req } = await signIn({ appUrl: "https://dash.test/app/" });
    const connect = await req("/connections/google-calendar/connect", {
      method: "POST",
      body,
    });
    expect(connect.status).toBe(200);
    const out = (await connect.json()) as {
      url: string;
      binding: string;
      expiresAt: string;
    };
    expect(out.binding).toHaveLength(43);
    expect(
      out.url.startsWith("https://dash.test/app/#conexion=autorizado"),
    ).toBe(true);
    const back = hashOf(out.url);
    const complete = {
      state: back.get("state"),
      ticket: back.get("ticket"),
      binding: out.binding,
    };
    const done = await req("/connections/google-calendar/complete", {
      method: "POST",
      body: complete,
    });
    expect(done.status).toBe(200);
    expect(
      ((await done.json()) as { connection: { state: string } }).connection
        .state,
    ).toBe("active");
    // Otra vez: ya se usó (422) y conectar de nuevo es 409.
    expect(
      (
        await req("/connections/google-calendar/complete", {
          method: "POST",
          body: complete,
        })
      ).status,
    ).toBe(422);
    expect(
      (
        await req("/connections/google-calendar/connect", {
          method: "POST",
          body,
        })
      ).status,
    ).toBe(409);
  });

  it("exige return, valida los 43 caracteres y el binding", async () => {
    const { req } = await signIn({ appUrl: "https://dash.test/app/" });
    expect(
      (
        await req("/connections/google-calendar/connect", {
          method: "POST",
          body: { return: "otra" },
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await req("/connections/google-calendar/complete", {
          method: "POST",
          body: { state: "x", ticket: "y", binding: "z" },
        })
      ).status,
    ).toBe(400);
    const out = (await (
      await req("/connections/google-calendar/connect", {
        method: "POST",
        body,
      })
    ).json()) as { url: string };
    const back = hashOf(out.url);
    const wrong = await req("/connections/google-calendar/complete", {
      method: "POST",
      body: {
        state: back.get("state"),
        ticket: back.get("ticket"),
        binding: "b".repeat(43),
      },
    });
    expect(wrong.status).toBe(422);
  });

  it("cancelado y vencido vuelven sin state ni ticket", async () => {
    for (const outcome of ["cancelado", "vencido"] as const) {
      const { req } = await signIn({
        appUrl: "https://dash.test/app/",
        calendarOutcome: () => outcome,
      });
      const out = (await (
        await req("/connections/google-calendar/connect", {
          method: "POST",
          body,
        })
      ).json()) as { url: string };
      const back = hashOf(out.url);
      expect(back.get("conexion")).toBe(outcome);
      expect(back.has("state")).toBe(false);
      backend?.stop();
    }
  });

  it("pasados 5 minutos del regreso, complete responde 422", async () => {
    let clock = Date.now();
    const { req } = await signIn({
      appUrl: "https://dash.test/app/",
      now: () => clock,
    });
    const out = (await (
      await req("/connections/google-calendar/connect", {
        method: "POST",
        body,
      })
    ).json()) as { url: string; binding: string };
    const back = hashOf(out.url);
    clock += 6 * 60_000;
    // El token de sesión también vence a los 15 min; con 6 sigue vigente.
    const late = await req("/connections/google-calendar/complete", {
      method: "POST",
      body: {
        state: back.get("state"),
        ticket: back.get("ticket"),
        binding: out.binding,
      },
    });
    expect(late.status).toBe(422);
  });

  it("sin cuerpo (cookie del panel) conecta como antes", async () => {
    const { req } = await signIn();
    const res = await req("/connections/google-calendar/connect", {
      method: "POST",
    });
    expect(res.status).toBe(200);
    expect(Object.keys((await res.json()) as object)).toEqual(["url"]);
  });
});

describe("simulador: avisos del paciente y disponibilidad", () => {
  it("patientAlert publica patient.alert y abre la ventana de 24 h", async () => {
    const { b, req } = await signIn();
    const agenda = (await (await req(`/agenda?day=${todayMx()}`)).json()) as {
      items: Array<{ id: string; patient: { alias: string } }>;
    };
    const ana = agenda.items.find((c) => c.patient.alias === "Ana López");
    expect(
      await (
        await req(`/plans`, {
          method: "POST",
          body: { steps: [`Mensaje ${ANA} | Hola`] },
        })
      ).status,
    ).toBe(422);
    b.patientAlert(ana?.id ?? "", "patient_message");
    expect(b.events()).toContainEqual({
      type: "patient.alert",
      data: { chargeId: ana?.id, kind: "patient_message" },
    });
    expect(
      (
        await req(`/plans`, {
          method: "POST",
          body: { steps: [`Mensaje ${ANA} | Hola`] },
        })
      ).status,
    ).toBe(201);
  });

  it("patientRequestsMove crea un plan del paciente con su aviso", async () => {
    const { b, req } = await signIn();
    const agenda = (await (await req(`/agenda?day=${todayMx()}`)).json()) as {
      items: Array<{ id: string; patient: { alias: string } }>;
    };
    const sofia = agenda.items.find((c) => c.patient.alias === "Sofía Herrera");
    const plan = b.patientRequestsMove(
      sofia?.id ?? "",
      mxInstant(shiftDay(todayMx(), 2), "11:00"),
    );
    expect(plan?.source).toBe("patient");
    expect(b.events()).toContainEqual({
      type: "patient.alert",
      data: { chargeId: sofia?.id, kind: "move_requested", planId: plan?.id },
    });
  });

  it("503 unavailable con Retry-After mientras no esté disponible", async () => {
    const { b, req } = await signIn();
    b.setUnavailable(true);
    const res = await req("/plans");
    expect(res.status).toBe(503);
    expect(res.headers.get("retry-after")).toBe("60");
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
      "unavailable",
    );
    b.setUnavailable(false);
    expect((await req("/plans")).status).toBe(200);
  });

  it("las preferencias incluyen patientAlert", async () => {
    const { req } = await signIn();
    const prefs = (await (await req("/notifications/preferences")).json()) as {
      patientAlert: boolean;
    };
    expect(prefs.patientAlert).toBe(true);
    const off = await req("/notifications/preferences", {
      method: "PATCH",
      body: { patientAlert: false },
    });
    expect(((await off.json()) as { patientAlert: boolean }).patientAlert).toBe(
      false,
    );
  });
});

describe("simulador: aviso de citas sin confirmar (D30)", () => {
  it("GET /me trae las horas y PATCH /me las cambia sin tocar el perfil", async () => {
    const { req } = await signIn();
    const me = (await (await req("/me")).json()) as {
      unconfirmedAlertHours: number;
      profile: unknown;
    };
    expect(me.unconfirmedAlertHours).toBe(2);
    for (const hours of [0, 3, 1]) {
      const res = await req("/me", {
        method: "PATCH",
        body: { unconfirmedAlertHours: hours },
      });
      expect(res.status).toBe(200);
      const after = (await (await req("/me")).json()) as typeof me;
      expect(after.unconfirmedAlertHours).toBe(hours);
      expect(after.profile).toEqual(me.profile);
    }
  });

  it("otro valor da 422 con el mensaje del servidor y no cambia nada", async () => {
    const { req } = await signIn();
    for (const bad of [4, -1, 1.5, "2", null]) {
      const res = await req("/me", {
        method: "PATCH",
        body: { unconfirmedAlertHours: bad },
      });
      expect(res.status).toBe(422);
      expect(
        ((await res.json()) as { error: { message: string } }).error.message,
      ).toBe(
        "El aviso de citas sin confirmar es 0 (apagado), 1, 2 o 3 horas antes.",
      );
    }
    const me = (await (await req("/me")).json()) as {
      unconfirmedAlertHours: number;
    };
    expect(me.unconfirmedAlertHours).toBe(2);
  });

  it("avisa con alias y hora y deja el mensaje del equipo con push:false", async () => {
    const { b, req } = await signIn();
    const id = b.simulateUnconfirmed();
    expect(id).toBeTruthy();
    const events = b.events();
    const alert = events.find((e) => e.type === "patient.alert");
    expect(alert?.data).toMatchObject({
      chargeId: id,
      kind: "appointment_unconfirmed",
      alias: "Luis Ramírez",
    });
    const chat = events.find((e) => e.type === "chat.message");
    expect(chat?.data).toMatchObject({ role: "asistente", push: false });
    const history = (await (await req("/chat/messages")).json()) as {
      items: { id: string; role: string; text: string }[];
    };
    const msg = history.items[0];
    expect(msg?.role).toBe("asistente");
    expect(msg?.text).toContain("«recuérdale»");
    const charge = (await (await req(`/charges/${id}`)).json()) as {
      status: string;
    };
    expect(charge.status).toBe("offered");
  });

  it("apagado no avisa ni escribe en el chat", async () => {
    const { b, req } = await signIn();
    await req("/me", { method: "PATCH", body: { unconfirmedAlertHours: 0 } });
    expect(b.simulateUnconfirmed()).toBeNull();
    expect(b.events().some((e) => e.type === "patient.alert")).toBe(false);
    expect(b.events().some((e) => e.type === "chat.message")).toBe(false);
  });
});
