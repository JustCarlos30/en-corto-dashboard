// Simulador del contrato v1 en el navegador (VITE_API_MOCK=1). Responde como
// el backend: mismas rutas, códigos y formas, incluido /events por SSE. Sirve
// para trabajar sin backend; no es la fuente de las reglas.
import { checkClabe } from "../../lib/clabe";
import { formatDateTime } from "../../lib/format";
import { normPhone } from "../../lib/patients";
import type {
  AppEvent,
  Charge,
  ChatMessage,
  ErrorCode,
  Plan,
  PlanStep,
  Scope,
  SignupDraft,
  SignupInput,
  TokenPair,
} from "../types";
import {
  DEMO_CODE,
  DEMO_PHONE,
  type DemoMe,
  patientId,
  type SeedState,
  seed,
} from "./seed";
import { type DraftEntry, parseStep, type StepOp } from "./steps";

/** Lo que el simulador recuerda de un paso para ejecutarlo al aprobar. */
type RunOp =
  | { kind: "charge"; entry: DraftEntry; patientId: string }
  | Exclude<StepOp, { kind: "drafts" }>;

interface MockSession {
  id: string;
  family: string;
  phone: string;
  scope: Scope;
  label: string;
  createdAt: string;
  lastUsedAt: string;
  access: string;
  accessExpiresAt: number;
  refresh: string;
  refreshExpiresAt: number;
  revoked: boolean;
}

interface Ctx {
  req: Request;
  url: URL;
  params: string[];
  session: MockSession | null;
  body: () => Promise<Record<string, unknown>>;
}

type Handler = (ctx: Ctx) => Response | Promise<Response>;

export interface MockOptions {
  now?: () => number;
  /** Milisegundos entre pagos simulados; 0 los apaga. */
  payEveryMs?: number;
  replyDelayMs?: number;
  accessTtlMs?: number;
  /**
   * Cuánto tarda el «worker» en cancelar un cobro o ejecutar un plan aprobado.
   * 0 (omisión): termina dentro de la espera del api y responde 200. Más:
   * cancelar responde 202 y aprobar deja el plan `pending`; el cambio llega
   * después por /events (`charge.updated`, `plan.updated`).
   */
  workerMs?: number;
}

const ACCESS_TTL = 15 * 60_000;
const REFRESH_TTL = 30 * 24 * 60 * 60_000;
const EVENTS_KEPT = 200;

function token(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let text = "";
  for (const b of bytes) text += String.fromCharCode(b);
  return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function json(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): Response {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

function fail(status: number, code: ErrorCode, message: string): Response {
  return json(status, { error: { code, message } });
}

const noContent = () => new Response(null, { status: 204 });

function page<T>(items: T[], url: URL) {
  const offset = Number(url.searchParams.get("cursor") ?? 0) || 0;
  const limit = Math.min(
    200,
    Math.max(1, Number(url.searchParams.get("limit") ?? 50) || 50),
  );
  const slice = items.slice(offset, offset + limit);
  return {
    items: slice,
    nextCursor: offset + limit < items.length ? String(offset + limit) : null,
  };
}

function dayOf(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Mexico_City",
  }).format(new Date(iso));
}

function maskClabe(clabe: string): string {
  return `•••• ${clabe.slice(-4)}`;
}

export function createMockBackend(options: MockOptions = {}) {
  const now = options.now ?? Date.now;
  const payEveryMs = options.payEveryMs ?? 12_000;
  const replyDelayMs = options.replyDelayMs ?? 1200;
  const accessTtl = options.accessTtlMs ?? ACCESS_TTL;
  const workerMs = options.workerMs ?? 0;
  const approving = new Set<string>();
  const stepOps = new WeakMap<PlanStep, RunOp>();
  const timers = new Set<ReturnType<typeof setTimeout>>();
  let cookieLogouts = 0;
  const state: SeedState = seed(new Date(now()));
  const sessions: MockSession[] = [];
  const usedRefresh = new Map<string, string>(); // refresh viejo → familia
  const otps = new Map<
    string,
    { code: string; expiresAt: number; tries: number }
  >();
  const accounts = new Map<string, DemoMe>([[DEMO_PHONE, state.me]]);
  const drafts = new Map<string, SignupInput>();
  const events: Array<{
    seq: number;
    type: AppEvent["type"];
    at: string;
    data: AppEvent["data"];
  }> = [];
  const listeners = new Set<() => void>();
  let seq = 100;
  let ids = 1000;
  let payTimer: ReturnType<typeof setInterval> | null = null;
  const nextId = (prefix: string) => `${prefix}_${++ids}`;
  const iso = () => new Date(now()).toISOString();

  // Una sesión de otro dispositivo para que «Sesiones» tenga qué revocar.
  sessions.push({
    id: "ses_iphone",
    family: "fam_iphone",
    phone: DEMO_PHONE,
    scope: "operator",
    label: "iPhone de Laura",
    createdAt: new Date(now() - 6 * 86_400_000).toISOString(),
    lastUsedAt: new Date(now() - 2 * 3_600_000).toISOString(),
    access: token(),
    accessExpiresAt: now() + accessTtl,
    refresh: token(),
    refreshExpiresAt: now() + REFRESH_TTL,
    revoked: false,
  });

  function publish(type: AppEvent["type"], data: AppEvent["data"]): void {
    events.push({ seq: ++seq, type, at: iso(), data });
    if (events.length > EVENTS_KEPT) events.shift();
    for (const listener of listeners) listener();
  }

  function issue(
    phone: string,
    scope: Scope,
    label: string,
    family = nextId("fam"),
  ): TokenPair {
    const session: MockSession = {
      id: nextId("ses"),
      family,
      phone,
      scope,
      label,
      createdAt: iso(),
      lastUsedAt: iso(),
      access: token(),
      accessExpiresAt: now() + accessTtl,
      refresh: token(),
      refreshExpiresAt: now() + REFRESH_TTL,
      revoked: false,
    };
    sessions.push(session);
    return pairOf(session);
  }

  function pairOf(s: MockSession): TokenPair {
    return {
      accessToken: s.access,
      accessExpiresAt: new Date(s.accessExpiresAt).toISOString(),
      refreshToken: s.refresh,
      refreshExpiresAt: new Date(s.refreshExpiresAt).toISOString(),
      scope: s.scope,
    };
  }

  function authenticate(req: Request): MockSession | null {
    const header = req.headers.get("authorization") ?? "";
    const match = header.match(/^Bearer (.+)$/);
    if (!match) return null;
    const s = sessions.find((x) => x.access === match[1] && !x.revoked);
    if (!s || s.accessExpiresAt <= now()) return null;
    s.lastUsedAt = iso();
    return s;
  }

  /** Aprobar, rechazar o vencer un plan publica `plan.updated` (D10). */
  function setPlanStatus(plan: Plan, status: Plan["status"]): void {
    plan.status = status;
    publish("plan.updated", { planId: plan.id, status });
  }

  function expirePlans(): void {
    for (const p of state.plans) {
      if (p.status === "pending" && new Date(p.expiresAt).getTime() <= now())
        setPlanStatus(p, "expired");
    }
  }

  function chargeById(id: string): Charge | undefined {
    return state.charges.find((c) => c.id === id);
  }

  function setStatus(charge: Charge, status: Charge["status"]): void {
    charge.status = status;
    publish("charge.updated", { chargeId: charge.id, status });
    if (status === "verified") {
      charge.verifiedAt = iso();
      publish("payment.verified", {
        chargeId: charge.id,
        amountMinor: charge.amountMinor,
        alias: charge.patient.alias,
        verifiedAt: charge.verifiedAt,
      });
    }
  }

  // Simula la confirmación del banco para los pendientes de hoy, menos Luis:
  // su captura nunca cuenta.
  function startPayments(): void {
    if (payTimer || payEveryMs <= 0) return;
    payTimer = setInterval(() => {
      const today = dayOf(iso());
      const next = state.charges.find(
        (c) =>
          c.status === "pending" &&
          dayOf(c.appointmentAt) === today &&
          c.patient.alias !== "Luis Peña",
      );
      if (next) setStatus(next, "verified");
      else if (payTimer) {
        clearInterval(payTimer);
        payTimer = null;
      }
    }, payEveryMs);
  }

  function pendingPlan(): Plan | undefined {
    return state.plans.find(
      (p) => p.status === "pending" && new Date(p.expiresAt).getTime() > now(),
    );
  }

  function proposePlan(
    steps: Array<Pick<PlanStep, "kind" | "summary"> & { op?: RunOp }>,
    source: Plan["source"],
  ): Plan {
    for (const old of state.plans)
      if (old.status === "pending") setPlanStatus(old, "expired");
    const plan: Plan = {
      id: nextId("plan"),
      status: "pending",
      source,
      createdAt: iso(),
      expiresAt: new Date(now() + 30 * 60_000).toISOString(),
      steps: steps.map(({ op, ...s }, i) => {
        const step: PlanStep = { ...s, n: i + 1, state: "pending" };
        if (op) stepOps.set(step, op);
        return step;
      }),
    };
    state.plans.unshift(plan);
    publish("plan.created", {
      planId: plan.id,
      steps: plan.steps.length,
      expiresAt: plan.expiresAt,
    });
    return plan;
  }

  /** El «banco» del simulador: el cobro nuevo pasa a pendiente y luego cae. */
  function simulatePayment(charge: Charge): void {
    if (payEveryMs <= 0) return;
    const later = (ms: number, fn: () => void) => {
      const timer = setTimeout(() => {
        timers.delete(timer);
        fn();
      }, ms);
      timers.add(timer);
    };
    const toPending = Math.min(1500, payEveryMs);
    later(toPending, () => {
      if (charge.status === "offered") setStatus(charge, "pending");
    });
    later(toPending + Math.min(payEveryMs, 5000), () => {
      if (charge.status === "pending") setStatus(charge, "verified");
    });
  }

  function runPlannedStep(step: PlanStep, op: RunOp): void {
    if (op.kind === "charge") {
      const patient = state.patients.find((p) => p.id === op.patientId);
      if (!patient) {
        step.state = "failed";
        step.result = "Ese paciente ya no está en tu lista.";
        return;
      }
      const charge: Charge = {
        id: nextId("cob"),
        patient: {
          id: patient.id,
          alias: patient.alias,
          phoneLast4: patient.phone.slice(-4),
        },
        amountMinor: op.entry.amountMinor,
        totalMinor: op.entry.amountMinor,
        ...(op.entry.depositMinor
          ? { depositMinor: op.entry.depositMinor }
          : {}),
        concept: op.entry.concept,
        appointmentAt: op.entry.appointmentAt,
        status: "offered",
        attendance: "scheduled",
        payMethod: "push",
        createdAt: iso(),
        approvedAt: iso(),
        expiresAt: new Date(now() + 86_400_000).toISOString(),
      };
      state.charges.push(charge);
      publish("charge.updated", {
        chargeId: charge.id,
        status: charge.status,
      });
      simulatePayment(charge);
      step.state = "done";
      step.result = "Cobro enviado. Te aviso cuando el banco confirme.";
    } else if (op.kind === "remind") {
      const charge = chargeById(op.id);
      step.state = charge ? "done" : "failed";
      step.result = charge
        ? `Listo, le recordaré a ${charge.patient.alias} ${formatDateTime(op.at)}.`
        : "Ya no encuentro esa cita.";
    } else if (op.kind === "attendance") {
      const charge = chargeById(op.id);
      if (!charge) {
        step.state = "failed";
        step.result = "Ya no encuentro esa cita.";
        return;
      }
      charge.attendance = op.value;
      publish("charge.updated", {
        chargeId: charge.id,
        status: charge.status,
      });
      step.state = "done";
      step.result = "Anotado.";
    } else if (op.kind === "event") {
      step.state = "done";
      step.result = "Agregado a tu calendario.";
    } else {
      if (!state.patients.some((p) => p.phone === op.phone))
        state.patients.push({
          id: patientId(++ids),
          alias: op.alias,
          phone: op.phone,
          consent: op.consent,
          reminders: op.consent,
        });
      step.state = "done";
      step.result = "Paciente guardado.";
    }
  }

  function runStep(step: PlanStep): void {
    const planned = stepOps.get(step);
    if (planned) {
      runPlannedStep(step, planned);
      return;
    }
    step.state = "done";
    if (step.kind === "remind") {
      const who =
        step.summary.match(
          /a ([A-ZÁÉÍÓÚÑ][\wáéíóúñ]+ [A-ZÁÉÍÓÚÑ][\wáéíóúñ]+)/,
        )?.[1] ?? "la paciente";
      step.result = `Listo, le escribí solo a ${who}.`;
    } else if (step.kind === "charge" || step.kind === "chargeNew") {
      const patient =
        state.patients.find((p) => step.summary.includes(p.alias)) ??
        state.patients[0];
      if (patient) {
        const charge: Charge = {
          id: nextId("cob"),
          patient: {
            id: patient.id,
            alias: patient.alias,
            phoneLast4: patient.phone.slice(-4),
          },
          amountMinor: state.me.profile.priceMinor,
          totalMinor: state.me.profile.priceMinor,
          concept: "Consulta",
          appointmentAt: new Date(now() + 3 * 86_400_000).toISOString(),
          status: "offered",
          attendance: "scheduled",
          payMethod: "push",
          createdAt: iso(),
          approvedAt: iso(),
          expiresAt: new Date(now() + 86_400_000).toISOString(),
        };
        state.charges.push(charge);
        publish("charge.updated", {
          chargeId: charge.id,
          status: charge.status,
        });
      }
      step.result = "Cobro enviado. Te aviso cuando el banco confirme.";
    } else {
      step.result = "Listo.";
    }
  }

  function assistantReply(text: string): void {
    const lower = text.toLowerCase();
    let reply: ChatMessage;
    const base = {
      id: nextId("msg"),
      role: "asistente" as const,
      channel: "app" as const,
      at: iso(),
    };
    const today = dayOf(iso());
    const todays = state.charges.filter(
      (c) => dayOf(c.appointmentAt) === today && c.status !== "cancelled",
    );
    if (/recu[eé]rd|falta|pendiente/.test(lower)) {
      const missing = todays.filter((c) => c.status === "pending");
      if (missing.length === 0) {
        reply = {
          ...base,
          text: "Hoy ya pagaron todos. No hay a quién recordarle.",
        };
      } else {
        const plan = proposePlan(
          missing.map((c) => ({
            kind: "remind" as const,
            summary: `Recordarle a ${c.patient.alias} (•••• ${c.patient.phoneLast4}) su pago de $${c.amountMinor / 100}.`,
          })),
          "assistant",
        );
        reply = {
          ...base,
          text: `Te propongo ${plan.steps.length} recordatorio(s). Apruébalos en Planes.`,
          planId: plan.id,
        };
      }
    } else if (/van|cu[aá]nto|resumen/.test(lower)) {
      const paid = todays.filter((c) => c.status === "verified");
      const total = paid.reduce((sum, c) => sum + c.amountMinor, 0);
      reply = {
        ...base,
        text: `Van ${paid.length} de ${todays.length}: $${(total / 100).toLocaleString("es-MX")} confirmados por el banco.`,
      };
    } else if (/cobra/.test(lower)) {
      const plan = proposePlan(
        [
          {
            kind: "chargeNew",
            summary: `Cobrar $${state.me.profile.priceMinor / 100} a Marta Ruiz por su próxima consulta.`,
          },
        ],
        "assistant",
      );
      reply = {
        ...base,
        text: "Preparé el cobro. No sale nada hasta que lo apruebes.",
        planId: plan.id,
      };
    } else {
      reply = {
        ...base,
        text: "Anotado. Si hay que cobrar o escribirle a alguien, primero te propongo un plan.",
      };
    }
    state.chat.unshift(reply);
    publish("chat.message", { messageId: reply.id, role: "asistente" });
  }

  function eventStream(req: Request): Response {
    const encoder = new TextEncoder();
    const header = req.headers.get("last-event-id");
    let cursor = header && /^\d+$/.test(header) ? Number(header) : seq;
    let cleanup = () => {};
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const send = (text: string) => {
          try {
            controller.enqueue(encoder.encode(text));
          } catch {
            cleanup();
          }
        };
        const oldest = events[0]?.seq ?? seq + 1;
        if (header && cursor < oldest - 1) {
          send("event: reset\ndata: {}\n\n");
          cursor = seq;
        }
        const flush = () => {
          for (const e of events) {
            if (e.seq <= cursor) continue;
            cursor = e.seq;
            const payload: AppEvent = {
              id: String(e.seq),
              type: e.type,
              at: e.at,
              data: e.data,
            };
            send(
              `id: ${e.seq}\nevent: ${e.type}\ndata: ${JSON.stringify(payload)}\n\n`,
            );
          }
        };
        send(": hola\n\n");
        flush();
        listeners.add(flush);
        const ping = setInterval(() => send(": ping\n\n"), 25_000);
        const cut = setTimeout(() => {
          cleanup();
          try {
            controller.close();
          } catch {
            // ya cerrado
          }
        }, 10 * 60_000);
        cleanup = () => {
          listeners.delete(flush);
          clearInterval(ping);
          clearTimeout(cut);
        };
        req.signal.addEventListener("abort", () => {
          cleanup();
          try {
            controller.close();
          } catch {
            // ya cerrado
          }
        });
      },
      cancel() {
        cleanup();
      },
    });
    startPayments();
    return new Response(stream, {
      status: 200,
      headers: { "content-type": "text/event-stream" },
    });
  }

  function findPatients(query: string) {
    const fold = (v: string) =>
      v.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
    const digits = query.replace(/\D/g, "").slice(-10);
    return state.patients.filter(
      (p) =>
        (digits.length === 10 && p.phone === digits) ||
        fold(p.alias) === fold(query),
    );
  }

  const routes: Array<
    [string, RegExp, Handler, "public" | "any" | "operator"]
  > = [
    [
      "POST",
      /^\/auth\/otp$/,
      async ({ body }) => {
        const phone = normPhone(String((await body()).phone ?? ""));
        if (!phone)
          return fail(400, "bad_request", "El teléfono debe tener 10 dígitos.");
        otps.set(phone, {
          code: DEMO_CODE,
          expiresAt: now() + 5 * 60_000,
          tries: 0,
        });
        return json(202, {
          expiresAt: new Date(now() + 5 * 60_000).toISOString(),
          resendAfterSeconds: 60,
          testCode: DEMO_CODE,
        });
      },
      "public",
    ],
    [
      "POST",
      /^\/auth\/otp\/verify$/,
      async ({ body }) => {
        const input = await body();
        const phone = normPhone(String(input.phone ?? ""));
        const otp = phone ? otps.get(phone) : undefined;
        if (!phone || !otp || otp.expiresAt < now() || otp.tries >= 5) {
          return fail(401, "unauthorized", "El código venció. Pide otro.");
        }
        if (String(input.code) !== otp.code) {
          otp.tries += 1;
          return fail(
            401,
            "unauthorized",
            "Ese código no es. Revisa el WhatsApp y vuelve a intentar.",
          );
        }
        otps.delete(phone);
        const label =
          typeof input.deviceLabel === "string"
            ? input.deviceLabel
            : "Navegador";
        return json(
          200,
          issue(phone, accounts.has(phone) ? "operator" : "signup", label),
        );
      },
      "public",
    ],
    [
      "POST",
      /^\/auth\/refresh$/,
      async ({ body }) => {
        const refresh = String((await body()).refreshToken ?? "");
        const reusedFamily = usedRefresh.get(refresh);
        if (reusedFamily) {
          // Reuso: posible robo. Se revoca toda la familia.
          for (const s of sessions)
            if (s.family === reusedFamily) s.revoked = true;
          return fail(
            401,
            "unauthorized",
            "Tu sesión se cerró por seguridad. Vuelve a entrar.",
          );
        }
        const s = sessions.find((x) => x.refresh === refresh && !x.revoked);
        if (!s || s.refreshExpiresAt <= now())
          return fail(
            401,
            "unauthorized",
            "Tu sesión terminó. Vuelve a entrar.",
          );
        usedRefresh.set(s.refresh, s.family);
        s.refresh = token();
        s.access = token();
        s.accessExpiresAt = now() + accessTtl;
        s.lastUsedAt = iso();
        return json(200, pairOf(s));
      },
      "public",
    ],
    [
      "POST",
      /^\/auth\/logout$/,
      ({ session }) => {
        if (session) session.revoked = true;
        return noContent();
      },
      "any",
    ],
    [
      "GET",
      /^\/auth\/sessions$/,
      ({ session }) =>
        json(200, {
          items: sessions
            .filter(
              (s) =>
                !s.revoked &&
                s.phone === session?.phone &&
                s.refreshExpiresAt > now(),
            )
            .map((s) => ({
              id: s.id,
              scope: s.scope,
              label: s.label,
              createdAt: s.createdAt,
              lastUsedAt: s.lastUsedAt,
              current: s.id === session?.id,
            })),
        }),
      "any",
    ],
    [
      "DELETE",
      /^\/auth\/sessions\/([^/]+)$/,
      ({ params, session }) => {
        const s = sessions.find(
          (x) => x.id === params[0] && x.phone === session?.phone && !x.revoked,
        );
        if (!s) return fail(404, "not_found", "Esa sesión ya no existe.");
        s.revoked = true;
        return noContent();
      },
      "any",
    ],
    [
      "GET",
      /^\/signup\/draft$/,
      ({ session }) => {
        const phone = session?.phone ?? "";
        const draft = drafts.get(phone);
        return json(200, {
          status: accounts.has(phone) ? "activa" : "prospecto",
          draft: draft ? toDraft(draft) : null,
        });
      },
      "any",
    ],
    [
      "PUT",
      /^\/signup\/draft$/,
      async ({ session, body }) => {
        const phone = session?.phone ?? "";
        if (accounts.has(phone))
          return fail(409, "conflict", "Este teléfono ya tiene cuenta.");
        const input = (await body()) as Partial<SignupInput>;
        const problem = signupProblem(input);
        if (problem) return fail(422, "unprocessable", problem);
        const draft = input as SignupInput;
        drafts.set(phone, { ...draft, depositMinor: draft.depositMinor ?? 0 });
        return json(200, { draft: toDraft(draft) });
      },
      "any",
    ],
    [
      "POST",
      /^\/signup\/confirm$/,
      ({ session }) => {
        const phone = session?.phone ?? "";
        const draft = drafts.get(phone);
        if (!draft || accounts.has(phone))
          return fail(409, "conflict", "No hay alta pendiente.");
        const me: DemoMe = {
          operatorId: nextId("op"),
          businessId: nextId("biz"),
          phone,
          profile: { ...toDraft(draft) },
          bank: { status: "por-registrar" },
          channel: "en-corto",
        };
        accounts.set(phone, me);
        drafts.delete(phone);
        for (const s of sessions)
          if (s.phone === phone && s.scope === "signup") s.scope = "operator";
        return json(200, me);
      },
      "any",
    ],
    [
      "GET",
      /^\/me$/,
      ({ session }) =>
        json(200, accounts.get(session?.phone ?? "") ?? state.me),
      "operator",
    ],
    [
      "PATCH",
      /^\/me$/,
      async ({ session, body }) => {
        const me = accounts.get(session?.phone ?? "") ?? state.me;
        const input = await body();
        if (Object.keys(input).length === 0)
          return fail(422, "unprocessable", "No hay cambios.");
        if (typeof input.clabe === "string") {
          if (!checkClabe(input.clabe).ok)
            return fail(422, "unprocessable", "Esa CLABE no es válida.");
          me.profile.clabeMasked = maskClabe(input.clabe);
          me.bank.status = "por-registrar";
        }
        if (typeof input.holder === "string") {
          me.profile.holder = input.holder;
          me.bank.status = "por-registrar";
        }
        for (const key of [
          "name",
          "clinic",
          "priceMinor",
          "depositMinor",
        ] as const) {
          if (input[key] !== undefined)
            Object.assign(me.profile, { [key]: input[key] });
        }
        if (input.specialty !== undefined) {
          if (input.specialty === null) me.profile.specialty = undefined;
          else me.profile.specialty = String(input.specialty);
        }
        return json(200, me);
      },
      "operator",
    ],
    [
      "GET",
      /^\/charges$/,
      ({ url }) => {
        const from = url.searchParams.get("from");
        const to = url.searchParams.get("to");
        const status = url.searchParams.get("status");
        const items = state.charges
          .filter((c) => {
            const day = dayOf(c.appointmentAt);
            return (
              (!from || day >= from) &&
              (!to || day <= to) &&
              (!status || c.status === status)
            );
          })
          .sort((a, b) => b.appointmentAt.localeCompare(a.appointmentAt));
        return json(200, page(items, url));
      },
      "operator",
    ],
    [
      "GET",
      /^\/charges\/([^/]+)$/,
      ({ params }) => {
        const charge = chargeById(params[0] ?? "");
        return charge
          ? json(200, charge)
          : fail(404, "not_found", "Ese cobro no existe.");
      },
      "operator",
    ],
    [
      "POST",
      /^\/charges\/([^/]+)\/cancel$/,
      ({ params }) => {
        const charge = chargeById(params[0] ?? "");
        if (!charge) return fail(404, "not_found", "Ese cobro no existe.");
        if (
          ["verified", "expired", "cancelled", "rejected"].includes(
            charge.status,
          )
        ) {
          return fail(409, "conflict", "Ese cobro ya no se puede cancelar.");
        }
        const cancel = () => {
          if (
            ["verified", "expired", "cancelled", "rejected"].includes(
              charge.status,
            )
          )
            return;
          charge.attendance = "cancelled";
          setStatus(charge, "cancelled");
        };
        if (workerMs > 0) {
          // El worker no alcanzó la espera del api: 202 con el cobro como está.
          const before = structuredClone(charge);
          setTimeout(cancel, workerMs);
          return json(202, before);
        }
        cancel();
        return json(200, charge);
      },
      "operator",
    ],
    [
      "GET",
      /^\/plans$/,
      ({ url }) => {
        expirePlans();
        const status = url.searchParams.get("status");
        return json(
          200,
          page(
            state.plans.filter((p) => !status || p.status === status),
            url,
          ),
        );
      },
      "operator",
    ],
    [
      "POST",
      /^\/plans$/,
      async ({ body }) => {
        const raw = (await body()).steps;
        if (
          !Array.isArray(raw) ||
          raw.length === 0 ||
          raw.length > 20 ||
          raw.some((x) => typeof x !== "string" || x.length > 300)
        ) {
          return fail(
            400,
            "bad_request",
            "steps: de 1 a 20 textos de hasta 300 caracteres.",
          );
        }
        const proposed: Array<
          Pick<PlanStep, "kind" | "summary"> & { op?: RunOp }
        > = [];
        for (const [index, text] of (raw as string[]).entries()) {
          const op = parseStep(text);
          if (!op)
            return fail(
              422,
              "unprocessable",
              `Paso ${index + 1}: formato inválido o paso no permitido.`,
            );
          if (op.kind === "drafts") {
            for (const entry of op.entries) {
              const found = findPatients(entry.query);
              const patient = found.length === 1 ? found[0] : undefined;
              if (!patient)
                return fail(
                  422,
                  "unprocessable",
                  `No hay coincidencia única para ${entry.query}. Usa el teléfono de 10 dígitos; no se crearon cobros.`,
                );
              if (!patient.consent)
                return fail(
                  422,
                  "unprocessable",
                  "Falta consentimiento del paciente. No se crearon cobros.",
                );
              proposed.push({
                kind: "chargeNew",
                summary: `💸 *$${(entry.amountMinor / 100).toFixed(2)}* a *${patient.alias}* · ${formatDateTime(entry.appointmentAt)} · ${entry.concept}`,
                op: { kind: "charge", entry, patientId: patient.id },
              });
            }
          } else if (op.kind === "remind") {
            const charge = chargeById(op.id);
            if (!charge)
              return fail(
                422,
                "unprocessable",
                `Paso ${index + 1}: no encuentro esa cita.`,
              );
            if (Date.parse(op.at) <= now())
              return fail(
                422,
                "unprocessable",
                `Paso ${index + 1}: la fecha del recordatorio ya pasó.`,
              );
            proposed.push({
              kind: "remind",
              summary: `⏰ Recordarle a ${charge.patient.alias} su pago · ${formatDateTime(op.at)}`,
              op,
            });
          } else if (op.kind === "attendance") {
            const charge = chargeById(op.id);
            if (!charge)
              return fail(
                422,
                "unprocessable",
                `Paso ${index + 1}: no encuentro esa cita.`,
              );
            const verb = {
              attended: "asistió",
              missed: "faltó",
              cancelled: "canceló",
            }[op.value];
            proposed.push({
              kind: "attendance",
              summary: `📋 ${charge.patient.alias} ${verb}`,
              op,
            });
          } else if (op.kind === "event") {
            if (!state.connections.some((c) => c.state === "active"))
              return fail(
                422,
                "unprocessable",
                `Paso ${index + 1}: no hay un calendario conectado.`,
              );
            proposed.push({
              kind: "event",
              summary: `📅 Agendar *${op.title}* · ${formatDateTime(op.start)}`,
              op,
            });
          } else {
            proposed.push({
              kind: "patient",
              summary: `👤 Alta de *${op.alias}*`,
              op,
            });
          }
        }
        return json(201, proposePlan(proposed, "app"));
      },
      "operator",
    ],
    [
      "GET",
      /^\/plans\/([^/]+)$/,
      ({ params }) => {
        const plan = state.plans.find((p) => p.id === params[0]);
        return plan
          ? json(200, plan)
          : fail(404, "not_found", "Ese plan no existe.");
      },
      "operator",
    ],
    [
      "POST",
      /^\/plans\/([^/]+)\/approve$/,
      async ({ params, body }) => {
        const plan = state.plans.find((p) => p.id === params[0]);
        if (!plan) return fail(404, "not_found", "Ese plan no existe.");
        if (plan !== pendingPlan())
          return fail(
            409,
            "conflict",
            "Ese plan venció, ya se aprobó o fue reemplazado.",
          );
        const chosen = (await body()).steps;
        const wanted = Array.isArray(chosen)
          ? new Set(chosen.map(Number))
          : null;
        const run = () => {
          for (const step of plan.steps) {
            if (step.state !== "pending") continue;
            if (!wanted || wanted.has(step.n)) runStep(step);
            else step.state = "skipped";
          }
          setPlanStatus(plan, "done");
        };
        if (workerMs > 0) {
          // Pasos en cola: el plan sigue `pending` hasta plan.updated.
          if (approving.has(plan.id))
            return fail(409, "conflict", "Ese plan ya se está ejecutando.");
          approving.add(plan.id);
          setTimeout(() => {
            approving.delete(plan.id);
            run();
          }, workerMs);
          return json(200, { plan: structuredClone(plan) });
        }
        run();
        return json(200, { plan });
      },
      "operator",
    ],
    [
      "POST",
      /^\/plans\/([^/]+)\/reject$/,
      ({ params }) => {
        const plan = state.plans.find((p) => p.id === params[0]);
        if (!plan) return fail(404, "not_found", "Ese plan no existe.");
        if (plan.status !== "pending")
          return fail(409, "conflict", "Ese plan ya no está pendiente.");
        for (const step of plan.steps)
          if (step.state === "pending") step.state = "skipped";
        setPlanStatus(plan, "rejected");
        return noContent();
      },
      "operator",
    ],
    [
      "GET",
      /^\/chat\/messages$/,
      ({ url }) => json(200, page(state.chat, url)),
      "operator",
    ],
    [
      "POST",
      /^\/chat\/messages$/,
      async ({ body }) => {
        const input = await body();
        const text = String(input.text ?? "").trim();
        if (!text || text.length > 2000)
          return fail(
            422,
            "unprocessable",
            "Escribe un mensaje de hasta 2000 caracteres.",
          );
        const clientId =
          typeof input.clientId === "string" ? input.clientId : undefined;
        const existing = clientId
          ? state.chat.find((m) => m.id === `app_${clientId}`)
          : undefined;
        if (existing) return json(202, existing);
        const message: ChatMessage = {
          id: clientId ? `app_${clientId}` : nextId("msg"),
          role: "operadora",
          channel: "app",
          text,
          status: "queued",
          at: iso(),
        };
        state.chat.unshift(message);
        setTimeout(() => {
          message.status = "done";
          assistantReply(text);
        }, replyDelayMs);
        return json(202, message);
      },
      "operator",
    ],
    [
      "GET",
      /^\/payments$/,
      ({ url }) => {
        const from = url.searchParams.get("from");
        const to = url.searchParams.get("to");
        const items = state.charges
          .filter((c) => c.status === "verified" && c.verifiedAt)
          .filter((c) => {
            const day = dayOf(c.verifiedAt ?? "");
            return (!from || day >= from) && (!to || day <= to);
          })
          .sort((a, b) =>
            (b.verifiedAt ?? "").localeCompare(a.verifiedAt ?? ""),
          )
          .map((c) => ({
            chargeId: c.id,
            alias: c.patient.alias,
            amountMinor: c.amountMinor,
            concept: c.concept,
            verifiedAt: c.verifiedAt ?? "",
          }));
        return json(200, page(items, url));
      },
      "operator",
    ],
    [
      "GET",
      /^\/patients$/,
      ({ url }) => {
        const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();
        const fold = (s: string) =>
          s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
        const items = state.patients
          .filter(
            (p) =>
              !q ||
              fold(p.alias).includes(fold(q)) ||
              p.phone.includes(q.replace(/\D/g, "") || "~"),
          )
          .sort((a, b) => a.alias.localeCompare(b.alias, "es"));
        return json(200, page(items, url));
      },
      "operator",
    ],
    [
      "POST",
      /^\/patients$/,
      async ({ body }) => {
        const list = (await body()).patients;
        if (!Array.isArray(list) || list.length === 0 || list.length > 200) {
          return fail(422, "unprocessable", "Manda de 1 a 200 pacientes.");
        }
        let saved = 0;
        let skipped = 0;
        for (const [index, raw] of list.entries()) {
          const row = raw as {
            alias?: unknown;
            phone?: unknown;
            consent?: unknown;
          };
          const alias = String(row.alias ?? "").trim();
          const phone = normPhone(String(row.phone ?? ""));
          if (
            !alias ||
            alias.length > 80 ||
            !phone ||
            typeof row.consent !== "boolean"
          ) {
            return fail(
              422,
              "unprocessable",
              `Fila ${index + 1}: revisa el nombre y el teléfono.`,
            );
          }
          const existing = state.patients.find((p) => p.phone === phone);
          if (existing) {
            skipped += 1;
            continue;
          }
          state.patients.push({
            id: patientId(++ids),
            alias,
            phone,
            consent: row.consent,
            reminders: row.consent,
          });
          saved += 1;
        }
        return json(200, { saved, skipped });
      },
      "operator",
    ],
    [
      "GET",
      /^\/patients\/([^/]+)$/,
      ({ params }) => {
        const patient = state.patients.find((p) => p.id === params[0]);
        if (!patient) return fail(404, "not_found", "Ese paciente no existe.");
        const charges = state.charges
          .filter((c) => c.patient.id === patient.id)
          .sort((a, b) => b.appointmentAt.localeCompare(a.appointmentAt))
          .slice(0, 50);
        return json(200, {
          ...patient,
          charges,
          stats: {
            verifiedPayments: charges.filter((c) => c.status === "verified")
              .length,
            missed: charges.filter((c) => c.attendance === "missed").length,
          },
        });
      },
      "operator",
    ],
    [
      "GET",
      /^\/agenda$/,
      ({ url }) => {
        const day = url.searchParams.get("day") ?? "";
        if (!/^\d{4}-\d{2}-\d{2}$/.test(day))
          return fail(400, "bad_request", "Falta el día (AAAA-MM-DD).");
        const items = state.charges
          .filter((c) => dayOf(c.appointmentAt) === day)
          .sort((a, b) => a.appointmentAt.localeCompare(b.appointmentAt));
        return json(200, { day, items });
      },
      "operator",
    ],
    [
      "GET",
      /^\/memory$/,
      () => json(200, { available: true, items: state.memory }),
      "operator",
    ],
    [
      "DELETE",
      /^\/memory\/([^/]+)$/,
      ({ params }) => {
        const index = state.memory.findIndex((m) => m.id === params[0]);
        if (index === -1) return fail(404, "not_found", "Ya no lo recuerdo.");
        state.memory.splice(index, 1);
        return noContent();
      },
      "operator",
    ],
    [
      "GET",
      /^\/connections$/,
      () => json(200, { available: true, items: state.connections }),
      "operator",
    ],
    [
      "POST",
      /^\/connections\/([^/]+)\/connect$/,
      ({ params, url }) => {
        const connection = state.connections.find(
          (c) => c.provider === params[0],
        );
        if (!connection)
          return fail(404, "not_found", "Esa conexión no existe.");
        if (connection.state === "active")
          return fail(409, "conflict", "Ya está conectada.");
        setTimeout(() => {
          connection.state = "active";
          connection.account = "l•••@gmail.com";
          connection.connectedAt = iso();
        }, 1500);
        return json(200, {
          url: `${url.origin}/ajustes?simulado=google-calendar`,
        });
      },
      "operator",
    ],
    [
      "POST",
      /^\/connections\/([^/]+)\/disconnect$/,
      ({ params }) => {
        const connection = state.connections.find(
          (c) => c.provider === params[0],
        );
        if (!connection || connection.state !== "active")
          return fail(409, "conflict", "No estaba conectada.");
        connection.state = "closing";
        setTimeout(() => {
          connection.state = "disconnected";
          connection.account = undefined;
          connection.connectedAt = undefined;
        }, 1500);
        return json(202, { state: "closing" });
      },
      "operator",
    ],
    [
      "GET",
      /^\/notifications\/preferences$/,
      () => json(200, state.prefs),
      "operator",
    ],
    [
      "PATCH",
      /^\/notifications\/preferences$/,
      async ({ body }) => {
        const input = await body();
        const keys = Object.keys(input);
        if (
          keys.length === 0 ||
          keys.some((k) => !(k in state.prefs) || typeof input[k] !== "boolean")
        ) {
          return fail(422, "unprocessable", "Preferencia inválida.");
        }
        Object.assign(state.prefs, input);
        return json(200, state.prefs);
      },
      "operator",
    ],
    ["GET", /^\/events$/, ({ req }) => eventStream(req), "operator"],
  ];

  async function handle(req: Request): Promise<Response> {
    const url = new URL(req.url);
    if (!url.pathname.startsWith("/v1/")) {
      // El panel (cookie) cierra sesión fuera de /v1 y responde 200.
      if (req.method === "POST" && url.pathname === "/auth/logout") {
        cookieLogouts += 1;
        return json(200, { status: "logged_out" });
      }
      return fail(404, "not_found", "Ruta desconocida.");
    }
    const path = url.pathname.slice(3);
    for (const [method, pattern, handler, access] of routes) {
      const match = path.match(pattern);
      if (!match || method !== req.method) continue;
      const session = access === "public" ? null : authenticate(req);
      if (access !== "public") {
        if (!session)
          return fail(
            401,
            "unauthorized",
            "Tu sesión terminó. Vuelve a entrar.",
          );
        const signupOk =
          path.startsWith("/signup") || path.startsWith("/auth/");
        if (session.scope === "signup" && !signupOk) {
          return fail(403, "signup_required", "Primero termina tu alta.");
        }
      }
      let parsed: Record<string, unknown> | null = null;
      return handler({
        req,
        url,
        params: match.slice(1),
        session,
        body: async () => {
          if (parsed) return parsed;
          const text = await req.text();
          parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
          return parsed;
        },
      });
    }
    return fail(404, "not_found", "Ruta desconocida.");
  }

  return {
    fetch: (input: Request | string, init?: RequestInit): Promise<Response> =>
      handle(new Request(input, init)).catch(() =>
        fail(400, "bad_request", "Solicitud inválida."),
      ),
    /** Para pruebas: dispara un evento como si llegara del backend. */
    publish,
    /** Para pruebas: los eventos publicados (lo que llega por /events). */
    events: () => events.map((e) => ({ type: e.type, data: e.data })),
    /** Para pruebas: cuántas veces se cerró la sesión del panel (cookie). */
    cookieLogouts: () => cookieLogouts,
    stop: () => {
      if (payTimer) clearInterval(payTimer);
      payTimer = null;
      for (const timer of timers) clearTimeout(timer);
      timers.clear();
    },
  };
}

function toDraft(input: SignupInput): SignupDraft {
  return {
    name: input.name,
    clinic: input.clinic,
    ...(input.specialty ? { specialty: input.specialty } : {}),
    priceMinor: input.priceMinor,
    depositMinor: input.depositMinor ?? 0,
    clabeMasked: maskClabe(input.clabe),
    holder: input.holder,
  };
}

function signupProblem(input: Partial<SignupInput>): string | null {
  const len = (v: unknown, min: number, max: number) =>
    typeof v === "string" && v.trim().length >= min && v.length <= max;
  if (!len(input.name, 2, 60)) return "Escribe tu nombre (2 a 60 letras).";
  if (!len(input.clinic, 2, 60)) return "Escribe el nombre del consultorio.";
  if (input.specialty !== undefined && !len(input.specialty, 0, 40))
    return "La especialidad es de hasta 40 letras.";
  if (
    typeof input.priceMinor !== "number" ||
    input.priceMinor < 100 ||
    input.priceMinor > 10_000_000
  ) {
    return "El precio va de $1 a $100,000.";
  }
  if (
    input.depositMinor !== undefined &&
    (typeof input.depositMinor !== "number" || input.depositMinor < 0)
  ) {
    return "El anticipo no puede ser negativo.";
  }
  if (typeof input.clabe !== "string" || !checkClabe(input.clabe).ok)
    return "Esa CLABE no es válida.";
  if (!len(input.holder, 2, 80))
    return "Escribe el nombre del titular de la cuenta.";
  return null;
}

export type MockBackend = ReturnType<typeof createMockBackend>;
