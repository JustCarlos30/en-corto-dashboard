// Simulador del contrato v1 en el navegador (VITE_API_MOCK=1). Responde como
// el backend: mismas rutas, códigos y formas, incluido /events por SSE. Sirve
// para trabajar sin backend; no es la fuente de las reglas.

import { MOCK_GOOGLE_OPERATOR } from "../../auth/mockGoogle";
import { checkClabe } from "../../lib/clabe";
import { formatDateTime, formatTime } from "../../lib/format";
import { normPhone } from "../../lib/patients";
import { INTRODUCTION_MAX, RULES_MAX, sampleMessage } from "../../lib/soul";
import type {
  AppEvent,
  Charge,
  ChatMessage,
  ErrorCode,
  Patient,
  Plan,
  PlanStep,
  Scope,
  SignupDraft,
  SignupInput,
  TokenPair,
} from "../types";
import {
  DEMO_PHONE,
  type DemoMe,
  emptySeed,
  MOCK_PASSWORD,
  MOCK_PASSWORD_EMAIL,
  patientId,
  type SeedState,
  seed,
} from "./seed";
import { type DraftEntry, parseStep, type StepOp } from "./steps";

/** Lo que el simulador recuerda de un paso para ejecutarlo al aprobar. */
type RunOp =
  | { kind: "charge"; entry: DraftEntry; patientId: string }
  | { kind: "move"; id: string; at: string; by?: "patient" }
  | { kind: "remember"; subject: string; fact: string }
  | Exclude<StepOp, { kind: "drafts" } | { kind: "move" }>;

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
  /**
   * Milisegundos entre estados del registro de la CLABE (worker). 0 (omisión
   * sin pagos simulados): el estado solo cambia con `settleBank`.
   */
  bankMs?: number;
  /** Cómo vuelve «Google» al conectar el calendario con bearer. */
  calendarOutcome?: () => "autorizado" | "cancelado" | "vencido";
  /** Dónde vive el dashboard (para armar la vuelta `…/app/#conexion=…`). */
  appUrl?: string;
  /**
   * `GET /me → clientChannel` de las cuentas nuevas (D26). Omisión: «window»,
   * sin plantilla de invitación (el cliente escribe primero).
   */
  clientChannel?: "template" | "window";
}

const BANK_MESSAGE: Record<string, string> = {
  "por-registrar": "Estamos dando de alta tu CLABE con el banco.",
  registrando: "Estamos dando de alta tu CLABE con el banco.",
  pendiente: "El banco está revisando tu cuenta. Aquí verás cuando cambie.",
  activa: "Tu cuenta está activa. Tus cobros CoDi llegan a ella.",
  rechazada:
    "El banco no pudo dar de alta esa CLABE con ese titular. Revisa que sean los de tu cuenta y vuelve a intentar.",
  "pendiente-manual":
    "Estamos revisando tu cuenta a mano. Aquí verás cuando cambie.",
};

type OauthRequest = {
  binding: string;
  state: string;
  ticket: string;
  sessionId: string;
  expiresAt: number;
  ticketUntil: number;
  outcome: "autorizado" | "cancelado" | "vencido";
  used: boolean;
};

function defaultAppUrl(): string {
  const base = (import.meta.env?.BASE_URL as string | undefined) ?? "/";
  const origin =
    typeof location === "undefined" ? "http://localhost" : location.origin;
  return `${origin}${base}`;
}

function defaultCalendarOutcome(): "autorizado" | "cancelado" | "vencido" {
  if (typeof location === "undefined") return "autorizado";
  const value = new URLSearchParams(location.search).get("calendario");
  return value === "cancelado" || value === "vencido" ? value : "autorizado";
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
  const bankMs = options.bankMs ?? (payEveryMs > 0 ? 3000 : 0);
  const appUrl = options.appUrl ?? defaultAppUrl();
  const clientChannel = options.clientChannel ?? "window";
  // `?calendario=cancelado|vencido` en la dirección de arranque prueba esas vueltas.
  const bootOutcome = defaultCalendarOutcome();
  const oauth = new Map<string, OauthRequest>();
  let unavailable = false;
  /** Carril del plan: «operator» o `patient:<chargeId>` (D16). */
  const lanes = new Map<string, string>();
  const bankAttempts = new Map<string, number>();
  const approving = new Set<string>();
  const stepOps = new WeakMap<PlanStep, RunOp>();
  const timers = new Set<ReturnType<typeof setTimeout>>();
  let cookieLogouts = 0;
  const demoState: SeedState = seed(new Date(now()));
  // Solo la cuenta de demo trae datos: una cuenta nueva empieza vacía.
  const ownStates = new Map<string, SeedState>();
  let state: SeedState = demoState;
  for (const m of demoState.patientMoves) {
    lanes.set(m.planId, `patient:${m.chargeId}`);
    const step = demoState.plans.find((p) => p.id === m.planId)?.steps[0];
    if (step)
      stepOps.set(step, {
        kind: "move",
        id: m.chargeId,
        at: m.at,
        by: "patient",
      });
  }
  const sessions: MockSession[] = [];
  const usedRefresh = new Map<string, string>(); // refresh viejo → familia
  const usedGoogleCodes = new Set<string>();
  const accounts = new Map<string, DemoMe>([[DEMO_PHONE, demoState.me]]);
  const drafts = new Map<string, SignupInput>();
  type AlertKind = Extract<AppEvent["data"], { kind: unknown }>["kind"];
  const events: Array<{
    seq: number;
    type: AppEvent["type"];
    at: string;
    data: AppEvent["data"];
  }> = [];
  const listeners = new Set<() => void>();
  let seq = 100;
  let ids = 1000;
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
    const lane = lanes.get(plan.id);
    // Un «Mover cita» que no se aprueba: el cobro vuelve a su lugar (D16).
    if (
      lane?.startsWith("patient:") &&
      (status === "rejected" || status === "expired")
    )
      publish("patient.alert", {
        chargeId: lane.slice("patient:".length),
        kind: "move_released",
        planId: plan.id,
      });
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

  // El banco solo confirma lo que ella aprobó en esta sesión (cobros nuevos y
  // el pago de quien recibe un recordatorio): nada cae de la nada. Luis manda
  // captura y sigue pendiente mientras nadie le recuerde.
  function startPayments(): void {}

  /** Tras un recordatorio aprobado, el paciente paga desde su banco. */
  function patientPaysAfterReminder(charge: Charge | undefined): void {
    if (!charge || payEveryMs <= 0 || charge.status !== "pending") return;
    later(2500, () => patientAlert(charge.id, "payment_sent"));
    later(2500 + Math.min(payEveryMs, 3000), () => {
      if (charge.status === "pending") setStatus(charge, "verified");
    });
  }

  function isOpen(plan: Plan): boolean {
    return (
      plan.status === "pending" && new Date(plan.expiresAt).getTime() > now()
    );
  }

  function proposePlan(
    steps: Array<Pick<PlanStep, "kind" | "summary"> & { op?: RunOp }>,
    source: Plan["source"],
    chargeId?: string,
  ): Plan {
    // Un plan nuevo solo reemplaza a los de su mismo carril.
    const lane =
      source === "patient" && chargeId ? `patient:${chargeId}` : "operator";
    for (const old of state.plans)
      if (
        old.status === "pending" &&
        (lanes.get(old.id) ?? "operator") === lane
      )
        setPlanStatus(old, "expired");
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
    lanes.set(plan.id, lane);
    state.plans.unshift(plan);
    publish("plan.created", {
      planId: plan.id,
      steps: plan.steps.length,
      expiresAt: plan.expiresAt,
    });
    return plan;
  }

  const later = (ms: number, fn: () => void) => {
    const timer = setTimeout(() => {
      timers.delete(timer);
      fn();
    }, ms);
    timers.add(timer);
  };

  type DemoAccount = (typeof state)["me"];
  function setBank(me: DemoAccount, status: DemoAccount["bank"]["status"]) {
    me.bank = {
      status,
      message: BANK_MESSAGE[status] ?? "",
      canRetry: status === "rechazada",
      updatedAt: iso(),
      ...(status === "rechazada" ? { reason: "INVALID_CLABE" } : {}),
    };
  }

  /** El «worker» del banco: en fila → pendiente → activa (o rechazada). */
  function runBankWorker(phone: string, me: DemoAccount): void {
    if (bankMs <= 0) return;
    const attempt = bankAttempts.get(phone) ?? 0;
    bankAttempts.set(phone, attempt + 1);
    later(bankMs, () => {
      if (me.bank.status !== "por-registrar") return;
      setBank(me, "pendiente");
      publish("bank.updated", { status: "pendiente" });
      later(bankMs, () => {
        if (me.bank.status !== "pendiente") return;
        // Demo: el primer registro de una cuenta nueva sale rechazado.
        const status =
          attempt === 0 && phone !== DEMO_PHONE ? "rechazada" : "activa";
        setBank(me, status);
        publish("bank.updated", { status });
      });
    });
  }

  const dayMs = 86_400_000;
  function windowOpen(phone: string): boolean {
    const last = state.inbox[phone];
    return last !== undefined && now() - Date.parse(last) < dayMs;
  }

  /** Motivo (sin «Paso N: ») por el que una cita no se puede mover; null si sí. */
  function moveProblem(
    charge: Charge | undefined,
    at: string,
    moving: ReadonlySet<string>,
  ): string | null {
    if (!charge) return "esa cita no existe o no es tuya.";
    if (charge.status === "cancelled" || charge.attendance === "cancelled")
      return "esa cita está cancelada.";
    if (charge.attendance !== "scheduled")
      return "esa cita ya se cerró (se registró si asistió o faltó); no se puede mover.";
    if (charge.status === "draft")
      return "esa cita todavía es un borrador sin aprobar; no se puede mover.";
    if (charge.status === "sending")
      return "el cobro CoDi de esa cita se está enviando a pey en este momento; espera unos minutos para moverla.";
    if (charge.status === "unknown")
      return "no se sabe si el cobro CoDi de esa cita llegó a pey; revísalo antes de moverla para no cobrar dos veces.";
    if (Date.parse(at) <= now()) return "la nueva fecha de la cita ya pasó.";
    if (Date.parse(at) === Date.parse(charge.appointmentAt))
      return "esa cita ya está en esa fecha y hora.";
    if (moving.has(charge.id)) return "esa cita ya se mueve en este plan.";
    return null;
  }

  /** Motivo por el que no se le puede escribir a ese paciente; null si sí. */
  function messageProblem(
    patient: Patient | undefined,
    texted: ReadonlySet<string>,
  ): string | null {
    if (!patient) return "no encuentro a ese paciente en tu lista.";
    if (!patient.consent)
      return `*${patient.alias}* no ha dado su consentimiento.`;
    if (state.optedOut.includes(patient.phone))
      return `*${patient.alias}* pidió BAJA; ya no se le puede escribir.`;
    if (!windowOpen(patient.phone))
      return `la ventana de 24 h de WhatsApp con *${patient.alias}* está cerrada: solo se le puede escribir si te escribió en las últimas 24 h.`;
    if (texted.has(patient.phone))
      return `ya hay un mensaje para *${patient.alias}* en este plan.`;
    return null;
  }

  function patientOf(charge: Charge): Patient | undefined {
    return state.patients.find((p) => p.id === charge.patient.id);
  }

  /** El «paciente» del simulador escribe, y eso abre su ventana de 24 h. */
  function patientAlert(
    chargeId: string,
    kind: AlertKind,
    planId?: string,
    extra: { alias?: string; appointmentAt?: string } = {},
  ): void {
    const charge = chargeById(chargeId);
    const patient = charge && patientOf(charge);
    if (
      patient &&
      (kind === "patient_message" ||
        kind === "move_requested" ||
        kind === "attendance_confirmed")
    )
      state.inbox[patient.phone] = iso();
    publish("patient.alert", {
      chargeId,
      kind,
      ...(planId ? { planId } : {}),
      ...extra,
    });
  }

  /**
   * Lo que hace el worker con una invitación sin contestar (D30), si el aviso
   * está prendido: `patient.alert` y un mensaje del equipo en el chat con
   * `push: false` (el aviso ya mandó el suyo). Devuelve si avisó.
   */
  function unconfirmedAppointment(chargeId: string): boolean {
    const charge = chargeById(chargeId);
    const me = state.me;
    if (charge?.status !== "offered" || me.unconfirmedAlertHours === 0)
      return false;
    patientAlert(charge.id, "appointment_unconfirmed", undefined, {
      alias: charge.patient.alias,
      appointmentAt: charge.appointmentAt,
    });
    const message: ChatMessage = {
      id: nextId("msg"),
      role: "asistente",
      channel: "app",
      text: `⏰ ${charge.patient.alias} no ha confirmado su cita de las ${formatTime(charge.appointmentAt)}. Le mandé un recordatorio por WhatsApp para que confirme.\n¿Le recuerdo, liberas el espacio o la dejas así? Respóndeme «recuérdale», «libera el espacio» o «déjala así».`,
      at: iso(),
    };
    state.chat.unshift(message);
    publish("chat.message", {
      messageId: message.id,
      role: "asistente",
      push: false,
    });
    return true;
  }

  function patientRequestsMove(chargeId: string, at: string): Plan | null {
    const charge = chargeById(chargeId);
    if (!charge || moveProblem(charge, at, new Set())) return null;
    const plan = proposePlan(
      [
        {
          kind: "move",
          summary: `${charge.patient.alias} pide mover su cita del ${formatDateTime(charge.appointmentAt)} al ${formatDateTime(at)}.`,
          op: { kind: "move", id: chargeId, at, by: "patient" },
        },
      ],
      "patient",
      chargeId,
    );
    patientAlert(chargeId, "move_requested", plan.id);
    return plan;
  }

  /** Lo que el paciente hace solo en la demo: escribe, confirma, paga. */
  let patientFlowStarted = false;
  function startPatientFlow(): void {
    if (patientFlowStarted || payEveryMs <= 0) return;
    patientFlowStarted = true;
    const today = dayOf(iso());
    const find = (alias: string) =>
      state.charges.find(
        (c) => c.patient.alias === alias && dayOf(c.appointmentAt) === today,
      );
    const luis = find("Luis Peña");
    const fer = find("Fernanda Cruz");
    if (luis) later(6000, () => patientAlert(luis.id, "patient_message"));
    if (fer) later(11_000, () => patientAlert(fer.id, "attendance_confirmed"));
    // D28/D29: un aviso que no salió (ventana cerrada) y un CoDi que venció.
    if (luis) later(16_000, () => patientAlert(luis.id, "payment_unanswered"));
    if (fer) later(21_000, () => patientAlert(fer.id, "patient_unreachable"));
    // D30: una invitación sin contestar a unas horas de la cita.
    later(26_000, simulateUnconfirmed);
  }

  /**
   * Demo (D30): nace la invitación de Luis Ramírez, sin contestar y a 2 h de la
   * cita, y el worker avisa. Devuelve el id del cobro, o null si el aviso está
   * apagado (la cita queda creada igual).
   */
  function simulateUnconfirmed(): string | null {
    const patient = state.patients.find((p) => p.alias === "Luis Ramírez");
    if (!patient) return null;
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
      appointmentAt: new Date(now() + 2 * 60 * 60_000).toISOString(),
      status: "offered",
      attendance: "scheduled",
      payMethod: "push",
      createdAt: iso(),
      approvedAt: iso(),
    };
    state.charges.push(charge);
    return unconfirmedAppointment(charge.id) ? charge.id : null;
  }

  /** Por qué no se puede cancelar (D24), o null: los motivos del 409 del servidor. */
  function cancelProblem(charge: Charge): string | null {
    if (charge.status === "verified")
      return "Ese cobro ya se pagó; no se puede cancelar.";
    if (charge.status === "cancelled") return "Ese cobro ya estaba cancelado.";
    if (charge.status === "sending")
      return "Ese cobro se está enviando al banco en este momento; intenta de nuevo en un minuto.";
    return null;
  }

  /** El «banco» del simulador: el cobro nuevo pasa a pendiente y luego cae. */
  function simulatePayment(charge: Charge): void {
    if (payEveryMs <= 0) return;
    later(700, () => patientAlert(charge.id, "payment_sent"));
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
      patientPaysAfterReminder(charge);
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
    } else if (op.kind === "move") {
      const charge = chargeById(op.id);
      const problem = moveProblem(charge, op.at, new Set());
      if (!charge || problem) {
        step.state = "failed";
        step.result =
          op.by === "patient"
            ? "⚠️ Esa cita ya no se puede mover."
            : `⚠️ No moví la cita: ${problem}`;
        return;
      }
      const alias = charge.patient.alias;
      const patient = patientOf(charge);
      charge.appointmentAt = op.at;
      publish("charge.updated", {
        chargeId: charge.id,
        status: charge.status,
      });
      step.state = "done";
      step.result =
        patient && !windowOpen(patient.phone)
          ? `Moví la cita de *${alias}* al ${formatDateTime(op.at)}. ⚠️ No le avisé a *${alias}*: su ventana de 24 h de WhatsApp está cerrada. Avísale tú del nuevo horario.`
          : `Moví la cita de *${alias}* al ${formatDateTime(op.at)} y le avisé por WhatsApp.`;
    } else if (op.kind === "remember") {
      state.memory.unshift({
        id: nextId("mem"),
        subject: op.subject,
        fact: op.fact,
        approvedAt: iso(),
      });
      step.state = "done";
      step.result =
        "Guardado. Lo verás en Ajustes, en lo que recuerda tu equipo.";
    } else if (op.kind === "cancel") {
      const charge = chargeById(op.id);
      const problem = charge
        ? cancelProblem(charge)
        : "Ya no encuentro ese cobro.";
      if (!charge || problem) {
        step.state = "failed";
        step.result = `⚠️ ${problem}`;
        return;
      }
      const sent =
        charge.status === "pending" ||
        charge.status === "unknown" ||
        charge.status === "expired";
      charge.attendance = "cancelled";
      setStatus(charge, "cancelled");
      step.state = "done";
      step.result = sent
        ? `Cancelé el cobro de *${charge.patient.alias}*. El cobro CoDi que ya le llegó no se puede retirar de su banco: si lo paga, el pago cuenta igual.`
        : `Cancelé el cobro de *${charge.patient.alias}* y ya no se le manda nada.`;
    } else if (op.kind === "message") {
      const patient = state.patients.find((p) => p.phone === op.phone);
      const problem = messageProblem(patient, new Set());
      if (!patient || problem) {
        step.state = "failed";
        step.result = `⚠️ No le escribí a ${patient ? `*${patient.alias}*` : "ese paciente"}: ${problem}`;
        return;
      }
      step.state = "done";
      step.result = `Mensaje enviado a *${patient.alias}*.`;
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
      patientPaysAfterReminder(
        state.charges.find(
          (c) =>
            c.status === "pending" &&
            c.patient.alias === who &&
            dayOf(c.appointmentAt) === dayOf(iso()),
        ),
      );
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

  /** Sin acentos ni mayúsculas, para entender «Recuérdale» y «recuerdale». */
  const plain = (v: string) =>
    v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

  const clock = (isoAt: string) =>
    new Date(isoAt).toLocaleTimeString("es-MX", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: "America/Mexico_City",
    });

  /** Pacientes a los que se refiere el texto: ganan los que coinciden con más palabras. */
  function patientsNamed(text: string): Patient[] {
    const words = new Set(plain(text).match(/[a-z]{3,}/g) ?? []);
    let best = 0;
    let found: Patient[] = [];
    for (const patient of state.patients) {
      const hits = plain(patient.alias)
        .split(/\s+/)
        .filter((w) => w.length >= 3 && words.has(w)).length;
      if (hits > best) {
        best = hits;
        found = [patient];
      } else if (hits > 0 && hits === best) found.push(patient);
    }
    return found;
  }

  function assistantReply(text: string): void {
    const lower = plain(text);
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
    const missing = todays.filter((c) => c.status === "pending");
    const money = (minor: number) =>
      `$${(minor / 100).toLocaleString("es-MX")}`;
    const remindStep = (c: Charge) => ({
      kind: "remind" as const,
      summary: `Recordarle a ${c.patient.alias} (•••• ${c.patient.phoneLast4}) su pago de ${money(c.amountMinor)} de hoy ${clock(c.appointmentAt)}.`,
      op: { kind: "remind" as const, id: c.id, at: iso() },
    });
    const propose = (
      lead: string,
      steps: Array<ReturnType<typeof remindStep>>,
    ) => {
      const plan = proposePlan(steps, "assistant");
      return { ...base, text: lead, planId: plan.id };
    };

    // «Recuerda que…» guarda algo en la memoria; «recuérdale» le escribe a un paciente.
    const remember = lower.match(/^\s*recuerda\s+(?:que\s+)?(\S[\s\S]*)$/);
    if (remember) {
      const raw = text.trim().replace(/^\s*recuerda\s+(?:que\s+)?/i, "");
      const fact = `${raw.charAt(0).toUpperCase()}${raw.slice(1)}`.replace(
        /[^.!?]$/,
        "$&.",
      );
      const who = patientsNamed(raw);
      const subject = who.length === 1 ? (who[0]?.alias ?? "") : "Consultorio";
      const plan = proposePlan(
        [
          {
            kind: "remember",
            summary: `Guardar en la memoria (${subject}): «${fact}»`,
            op: { kind: "remember", subject, fact },
          },
        ],
        "assistant",
      );
      reply = {
        ...base,
        text: "Esto es lo que voy a recordar. Apruébalo y lo guardo.",
        planId: plan.id,
      };
    } else if (/\b(escribe|escribele|saluda|saludala|saludalo)\b/.test(lower)) {
      // Un mensaje libre al paciente: se redacta con la voz y el trato del alma.
      const named = patientsNamed(text);
      const patient = named.length === 1 ? named[0] : undefined;
      if (!patient) {
        reply = {
          ...base,
          text: "¿A cuál paciente? Dime su nombre y te dejo el mensaje para aprobar.",
        };
      } else {
        const { voice, treatment } = state.soul;
        const draft = sampleMessage(
          voice,
          treatment,
          patient.alias.split(" ")[0],
        );
        const plan = proposePlan(
          [
            {
              kind: "message",
              summary: `✉️ Mensaje a *${patient.alias}*: «${draft}»`,
              op: { kind: "message", phone: patient.phone, text: draft },
            },
          ],
          "assistant",
        );
        reply = {
          ...base,
          text: `Te lo dejo redactado con tu voz ${voice} y hablándole de ${treatment === "usted" ? "usted" : "tú"}. Apruébalo y se lo mando.`,
          planId: plan.id,
        };
      }
    } else if (/recuerdal|\bfalta|faltan|pendiente|quien debe/.test(lower)) {
      const named = patientsNamed(text);
      const namedMissing = missing.filter((c) =>
        named.some((p) => p.id === c.patient.id),
      );
      if (named.length > 1) {
        const list = named
          .map((p) => {
            const c = todays.find((x) => x.patient.id === p.id);
            return c
              ? `${p.alias} (hoy ${clock(c.appointmentAt)})`
              : `${p.alias} (sin cita hoy)`;
          })
          .join(" o ");
        reply = {
          ...base,
          text: `¿Cuál ${named[0]?.alias.split(" ")[0]}? Tienes ${named.length === 2 ? "dos" : named.length}: ${list}.`,
        };
      } else if (named.length === 1) {
        reply = namedMissing.length
          ? propose(
              "Te dejo el recordatorio para aprobar. Solo le escribo a quien falta.",
              namedMissing.map(remindStep),
            )
          : {
              ...base,
              text: `${named[0]?.alias} no tiene un pago pendiente hoy. No le escribo.`,
            };
      } else if (missing.length === 0) {
        reply = {
          ...base,
          text: "Hoy ya pagaron todos. No hay a quién recordarle.",
        };
      } else {
        reply = propose(
          `Van ${todays.length - missing.length} de ${todays.length}. ${
            missing.length === 1
              ? `Solo falta ${missing[0]?.patient.alias}. Te dejo el recordatorio para aprobar.`
              : `Faltan ${missing.map((c) => c.patient.alias).join(", ")}. Te dejo los recordatorios para aprobar.`
          }`,
          missing.map(remindStep),
        );
      }
    } else if (/\bvan\b|cuanto|resumen|como voy/.test(lower)) {
      const paid = todays.filter((c) => c.status === "verified");
      const total = paid.reduce((sum, c) => sum + c.amountMinor, 0);
      reply = {
        ...base,
        text: `Van ${paid.length} de ${todays.length}: ${money(total)} confirmados por el banco.`,
      };
    } else if (/cobra/.test(lower)) {
      if (todays.length === 0) {
        reply = {
          ...base,
          text: "Hoy no tienes citas. Agenda una desde «Nuevo» y te preparo el cobro.",
        };
      } else {
        const paid = todays.filter((c) => c.status === "verified").length;
        const sent = todays.filter((c) =>
          ["offered", "sending", "pending"].includes(c.status),
        );
        reply = {
          ...base,
          text: `Hoy tienes ${todays.length} citas y todas ya tienen su cobro CoDi de ${money(state.me.profile.priceMinor)}: ${paid} pagaron${
            sent.length
              ? ` y falta ${sent.map((c) => c.patient.alias).join(", ")}`
              : ""
          }. No cobro dos veces.${sent.length ? " Si quieres, dime «recuérdale»." : ""}`,
        };
      }
    } else {
      reply = {
        ...base,
        text: "Anotado. Si hay que cobrar o escribirle a alguien, primero te lo propongo y tú apruebas.",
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
    startPatientFlow();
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
      "GET",
      /^\/auth\/methods$/,
      async () => json(200, { google: true, password: true }),
      "public",
    ],
    [
      "POST",
      /^\/auth\/password$/,
      async ({ body }) => {
        const input = await body();
        if (
          input.email !== MOCK_PASSWORD_EMAIL ||
          input.password !== MOCK_PASSWORD
        )
          return fail(401, "invalid_credentials", "Credenciales inválidas.");
        const label =
          typeof input.deviceLabel === "string"
            ? input.deviceLabel
            : "Navegador";
        return json(200, issue(DEMO_PHONE, "operator", label));
      },
      "public",
    ],
    [
      "POST",
      /^\/auth\/google\/exchange$/,
      async ({ body }) => {
        const input = await body();
        const code = String(input.code ?? "");
        if (!/^[A-Za-z0-9_-]{43}$/.test(code) || "verifier" in input)
          return fail(400, "bad_request", "Código con forma inválida.");
        if (usedGoogleCodes.has(code))
          return fail(401, "unauthorized", "Se venció el intento.");
        usedGoogleCodes.add(code);
        // El simulador no habla con Google: el código ES la cuenta.
        const identity = code === MOCK_GOOGLE_OPERATOR ? DEMO_PHONE : code;
        const label =
          typeof input.deviceLabel === "string"
            ? input.deviceLabel
            : "Navegador";
        return json(
          200,
          issue(
            identity,
            accounts.has(identity) ? "operator" : "signup",
            label,
          ),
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
        drafts.set(phone, {
          ...draft,
          depositMinor: draft.depositMinor ?? 0,
          depositPercent: draft.depositPercent ?? 0,
        });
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
          phone: null,
          profile: { ...toDraft(draft) },
          bank: { status: "por-registrar" },
          channel: "en-corto",
          clientChannel,
          unconfirmedAlertHours: 0,
          canCharge: true,
        };
        setBank(me, "por-registrar");
        accounts.set(phone, me);
        ownStates.set(phone, emptySeed(me));
        runBankWorker(phone, me);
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
      "POST",
      /^\/me\/bank\/retry$/,
      ({ session }) => {
        const phone = session?.phone ?? "";
        const me = accounts.get(phone) ?? state.me;
        const status = me.bank.status;
        if (status === "rechazada") {
          setBank(me, "por-registrar");
          runBankWorker(phone, me);
        } else if (status === "activa")
          return fail(409, "conflict", "Tu cuenta ya está activa.");
        else if (status === "pendiente-manual")
          return fail(
            409,
            "conflict",
            "La estamos revisando a mano; no hace falta reintentar.",
          );
        return json(202, me);
      },
      "operator",
    ],
    [
      "PATCH",
      /^\/me$/,
      async ({ session, body }) => {
        const me = accounts.get(session?.phone ?? "") ?? state.me;
        const input = await body();
        let bankChanged = false;
        if (Object.keys(input).length === 0)
          return fail(422, "unprocessable", "No hay cambios.");
        if ("unconfirmedAlertHours" in input) {
          const h = input.unconfirmedAlertHours;
          if (h !== 0 && h !== 1 && h !== 2 && h !== 3)
            return fail(
              422,
              "unprocessable",
              "El aviso de citas sin confirmar es 0 (apagado), 1, 2 o 3 horas antes.",
            );
          me.unconfirmedAlertHours = h;
          delete input.unconfirmedAlertHours;
          // Solo el aviso: no reescribe el perfil.
          if (Object.keys(input).length === 0) return json(200, me);
        }
        if (typeof input.clabe === "string") {
          if (!checkClabe(input.clabe).ok)
            return fail(422, "unprocessable", "Esa CLABE no es válida.");
          me.profile.clabeMasked = maskClabe(input.clabe);
          bankChanged = true;
        }
        if (typeof input.holder === "string") {
          me.profile.holder = input.holder;
          bankChanged = true;
        }
        const depositIssue = depositProblem(input);
        if (depositIssue) return fail(422, "unprocessable", depositIssue);
        for (const key of [
          "name",
          "clinic",
          "priceMinor",
          "depositMinor",
          "depositPercent",
        ] as const) {
          if (input[key] !== undefined)
            Object.assign(me.profile, { [key]: input[key] });
        }
        // Mandar uno > 0 sin el otro pone el otro en 0 (D27).
        if (
          Number(input.depositPercent) > 0 &&
          input.depositMinor === undefined
        )
          me.profile.depositMinor = 0;
        if (
          Number(input.depositMinor) > 0 &&
          input.depositPercent === undefined
        )
          me.profile.depositPercent = 0;
        if (input.specialty !== undefined) {
          if (input.specialty === null) me.profile.specialty = undefined;
          else me.profile.specialty = String(input.specialty);
        }
        if (bankChanged) {
          setBank(me, "por-registrar");
          runBankWorker(session?.phone ?? "", me);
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
        const problem = cancelProblem(charge);
        if (problem) return fail(409, "conflict", problem);
        const cancel = () => {
          if (cancelProblem(charge)) return;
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
        const moving = new Set<string>();
        const texted = new Set<string>();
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
          } else if (op.kind === "move") {
            const charge = chargeById(op.id);
            const problem = moveProblem(charge, op.at, moving);
            if (!charge || problem)
              return fail(
                422,
                "unprocessable",
                `Paso ${index + 1}: ${problem}`,
              );
            moving.add(charge.id);
            proposed.push({
              kind: "move",
              summary: `📆 Mover la cita de *${charge.patient.alias}* del ${formatDateTime(charge.appointmentAt)} al ${formatDateTime(op.at)}.`,
              op,
            });
          } else if (op.kind === "message") {
            if (index >= 3)
              return fail(
                422,
                "unprocessable",
                `Paso ${index + 1}: máximo 3 mensajes por plan.`,
              );
            const patient = state.patients.find((p) => p.phone === op.phone);
            const problem = messageProblem(patient, texted);
            if (!patient || problem)
              return fail(
                422,
                "unprocessable",
                `Paso ${index + 1}: ${problem}`,
              );
            texted.add(patient.phone);
            proposed.push({
              kind: "message",
              summary: `✉️ Mensaje a *${patient.alias}*: «${op.text}»`,
              op,
            });
          } else if (op.kind === "cancel") {
            const charge = chargeById(op.id);
            const problem = charge
              ? cancelProblem(charge)
              : "no encuentro ese cobro.";
            if (!charge || problem)
              return fail(
                422,
                "unprocessable",
                `Paso ${index + 1}: ${problem}`,
              );
            proposed.push({
              kind: "cancel",
              summary: `🚫 Cancelar el cobro de *${charge.patient.alias}* · ${formatDateTime(charge.appointmentAt)} · $${(charge.amountMinor / 100).toFixed(2)}`,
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
        if (!isOpen(plan))
          return fail(
            409,
            "conflict",
            "Ese plan venció, ya se decidió o lo reemplazó otro.",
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
    ["GET", /^\/soul$/, () => json(200, state.soul), "operator"],
    [
      "PUT",
      /^\/soul$/,
      async ({ body }) => {
        const input = await body();
        const voice = input.voice;
        const treatment = input.treatment;
        const { introduction, rules } = input;
        if (voice !== "cercana" && voice !== "formal" && voice !== "directa")
          return fail(400, "bad_request", "La voz no es válida.");
        if (treatment !== "tu" && treatment !== "usted")
          return fail(400, "bad_request", "El trato no es válido.");
        if (typeof introduction !== "string" || typeof rules !== "string")
          return fail(
            400,
            "bad_request",
            "Faltan la presentación y las reglas.",
          );
        if (introduction.length > INTRODUCTION_MAX)
          return fail(
            400,
            "bad_request",
            `La presentación admite hasta ${INTRODUCTION_MAX} caracteres.`,
          );
        if (rules.length > RULES_MAX)
          return fail(
            400,
            "bad_request",
            `Las reglas admiten hasta ${RULES_MAX} caracteres.`,
          );
        state.soul = {
          voice,
          treatment,
          introduction,
          rules,
          updatedAt: iso(),
        };
        return json(200, state.soul);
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
      async ({ params, url, body, session }) => {
        const connection = state.connections.find(
          (c) => c.provider === params[0],
        );
        if (!connection)
          return fail(404, "not_found", "Esa conexión no existe.");
        const input = await body();
        if (Object.keys(input).length === 0) {
          // Cookie del panel: sin cuerpo; el navegador vuelve a /oauth/callback.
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
        }
        if (!["web", "app", "app-link"].includes(String(input.return)))
          return fail(
            400,
            "bad_request",
            "return debe ser web, app o app-link.",
          );
        if (connection.state === "active")
          return fail(409, "conflict", "Ya está conectada.");
        const outcome = options.calendarOutcome?.() ?? bootOutcome;
        const request: OauthRequest = {
          binding: token(),
          state: token(),
          ticket: token(),
          sessionId: session?.id ?? "",
          expiresAt: now() + 10 * 60_000,
          ticketUntil: now() + 5 * 60_000,
          outcome,
          used: outcome !== "autorizado",
        };
        oauth.set(request.state, request);
        // «Google» del simulador: vuelve directo a la app con el resultado.
        const back = new URLSearchParams({
          conexion: outcome,
          proveedor: String(params[0]),
        });
        if (outcome === "autorizado") {
          back.set("state", request.state);
          back.set("ticket", request.ticket);
        }
        return json(200, {
          url: `${appUrl}#${back}`,
          binding: request.binding,
          expiresAt: new Date(request.expiresAt).toISOString(),
        });
      },
      "operator",
    ],
    [
      "POST",
      /^\/connections\/([^/]+)\/complete$/,
      async ({ params, body, session }) => {
        const connection = state.connections.find(
          (c) => c.provider === params[0],
        );
        if (!connection)
          return fail(404, "not_found", "Esa conexión no existe.");
        const input = await body();
        const field = (key: string) => {
          const value = input[key];
          return typeof value === "string" && value.length === 43
            ? value
            : null;
        };
        const [stateKey, ticket, binding] = [
          field("state"),
          field("ticket"),
          field("binding"),
        ];
        if (!stateKey || !ticket || !binding)
          return fail(
            400,
            "bad_request",
            "state, ticket y binding son de 43 caracteres.",
          );
        const request = oauth.get(stateKey);
        if (
          !request ||
          request.used ||
          request.ticket !== ticket ||
          request.binding !== binding ||
          request.sessionId !== session?.id ||
          now() > request.expiresAt ||
          now() > request.ticketUntil
        )
          return fail(
            422,
            "unprocessable",
            "La autorización venció, ya se usó o no es de esta sesión. Vuelve a empezar.",
          );
        if (connection.state === "active")
          return fail(409, "conflict", "Ya estaba conectada.");
        request.used = true;
        connection.state = "active";
        connection.account = "l•••@gmail.com";
        connection.connectedAt = iso();
        return json(200, { connection });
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
    if (unavailable)
      return json(
        503,
        { error: { code: "unavailable", message: "No disponible por ahora." } },
        { "retry-after": "60" },
      );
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
      if (session) state = ownStates.get(session.phone) ?? demoState;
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
    /** El worker del banco termina el registro: publica `bank.updated`. */
    settleBank: (
      status: "pendiente" | "activa" | "rechazada" | "pendiente-manual",
      phone: string = DEMO_PHONE,
    ) => {
      setBank(accounts.get(phone) ?? state.me, status);
      publish("bank.updated", { status });
    },
    /** El banco confirma un pago: `payment.verified` como si llegara de pey. */
    verifyCharge: (chargeId: string) => {
      const charge = chargeById(chargeId);
      if (charge) setStatus(charge, "verified");
    },
    /** El paciente hace algo en WhatsApp: llega `patient.alert`. */
    patientAlert,
    /** Demo (D30): una invitación sin contestar y su aviso; null si está apagado. */
    simulateUnconfirmed,
    /** El paciente pide mover su cita: nace un plan propio y su aviso. */
    patientRequestsMove,
    /** Todas las rutas /v1 contestan 503 `unavailable` (o dejan de hacerlo). */
    setUnavailable: (value: boolean) => {
      unavailable = value;
    },
    /** Para pruebas: dispara un evento como si llegara del backend. */
    publish,
    /** Para pruebas: los eventos publicados (lo que llega por /events). */
    events: () => events.map((e) => ({ type: e.type, data: e.data })),
    /** Para pruebas: cuántas veces se cerró la sesión del panel (cookie). */
    cookieLogouts: () => cookieLogouts,
    stop: () => {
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
    depositPercent: input.depositPercent ?? 0,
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
  const deposit = depositProblem(input);
  if (deposit) return deposit;
  if (typeof input.clabe !== "string" || !checkClabe(input.clabe).ok)
    return "Esa CLABE no es válida.";
  if (!len(input.holder, 2, 80))
    return "Escribe el nombre del titular de la cuenta.";
  return null;
}

/** Las reglas del anticipo del servidor (D27): fijo o porcentaje, no los dos. */
function depositProblem(input: {
  depositMinor?: unknown;
  depositPercent?: unknown;
}): string | null {
  const { depositMinor: fixed, depositPercent: pct } = input;
  if (fixed !== undefined && (typeof fixed !== "number" || fixed < 0))
    return "El anticipo no puede ser negativo.";
  if (
    pct !== undefined &&
    (typeof pct !== "number" || !Number.isInteger(pct) || pct < 0 || pct > 90)
  )
    return "El anticipo en porcentaje debe ser un número entero de 0 a 90.";
  if (
    typeof fixed === "number" &&
    fixed > 0 &&
    typeof pct === "number" &&
    pct > 0
  )
    return "Elige un anticipo fijo o un porcentaje, no los dos.";
  return null;
}

export type MockBackend = ReturnType<typeof createMockBackend>;
