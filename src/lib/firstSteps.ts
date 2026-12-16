// «Primeros pasos»: la lista corta del chat para una cuenta que empieza. Mismo
// modelo que la app móvil (src/lib/first-steps.ts y account-signals.ts de
// en-corto-mobile): cada palomita sale de datos del servidor, así que es la
// misma en otro equipo; en el navegador solo se guarda si la cerró o la plegó.
//
// Los pasos y de dónde sale cada palomita:
// 1. Cuenta lista — GET /me → bank.status `activa` (sin banco propio: lista).
//    Mientras el banco revisa, el paso «espera»: no hay nada que ella haga.
// 2. Agrega tu primer paciente — GET /patients trae al menos uno.
// 3. Agenda y cobra tu primera cita — algún cobro ya aprobado (GET /charges).
// 4. Pídele a tu paciente que te escriba por WhatsApp — SOLO si GET /me dice
//    `clientChannel: "window"` (sin plantilla de invitación, D26). Cuenta como
//    hecho cuando algún paciente ya contestó por WhatsApp: eligió cómo pagar o
//    pagó (un cobro en `sending`, `pending` o `verified`).
// 5. Conecta tu calendario (opcional) — GET /connections, google-calendar activo.
// Cada señal es null mientras carga o si falló: nada dice «no tienes
// pacientes» sin saberlo.

import type { BankStatus, Charge, Connection, Me, Patient } from "../api/types";
import type { AgentId } from "./agents";
import { BANK_PENDING_LINE } from "./bank";
import { NEUTRAL, type Vocab } from "./business";

export interface ClientsInfo {
  /** 0 = ninguno; 1 = al menos uno (la página es de un elemento). */
  count: number;
  /** Primer nombre del primer paciente (para «Agenda a Ana…»). */
  firstName: string | null;
}

export interface ChargesInfo {
  /** Hay al menos una cita o cobro (cualquier estado). */
  any: boolean;
  /** Hay al menos un cobro aprobado (ya salió de borrador). */
  approved: boolean;
  /** Cobros aprobados que siguen sin pagarse. */
  unpaid: number;
  /** Algún paciente ya contestó por WhatsApp (eligió cómo pagar o pagó). */
  answered: boolean;
}

export interface AccountSignals {
  /** Pasos por aprobar. */
  pending: number | null;
  clients: ClientsInfo | null;
  charges: ChargesInfo | null;
  calendar: boolean | null;
  /** Estado de la CLABE; "none" si la cuenta no tiene banco propio. */
  bank: BankStatus | "none" | null;
  /** `window`: el paciente escribe primero (solo entonces hay paso de WhatsApp). */
  clientChannel: Me["clientChannel"] | null;
}

export function clientsInfo(page: {
  items: Patient[];
  nextCursor: string | null;
}): ClientsInfo {
  const first = page.items[0];
  return {
    count: page.items.length > 0 || page.nextCursor ? 1 : 0,
    firstName: first?.alias.trim().split(/\s+/)[0] || null,
  };
}

const ANSWERED: ReadonlySet<Charge["status"]> = new Set([
  "sending",
  "pending",
  "verified",
]);
const UNPAID: ReadonlySet<Charge["status"]> = new Set(["offered", "pending"]);

export function chargesInfo(items: readonly Charge[]): ChargesInfo {
  return {
    any: items.length > 0,
    approved: items.some(
      (c) =>
        !!c.approvedAt || (c.status !== "draft" && c.status !== "cancelled"),
    ),
    unpaid: items.filter((c) => UNPAID.has(c.status)).length,
    answered: items.some((c) => ANSWERED.has(c.status)),
  };
}

export function calendarConnected(items: readonly Connection[]): boolean {
  return items.some(
    (c) => c.provider === "google-calendar" && c.state === "active",
  );
}

export function bankSignal(me: Me | null | undefined): AccountSignals["bank"] {
  if (!me) return null;
  return me.bank ? me.bank.status : "none";
}

export type FirstStepId =
  | "cuenta"
  | "cliente"
  | "cita"
  | "whatsapp"
  | "calendario";

/** done: hecho · todo: le toca a ella · waiting: lo hace el banco · unknown: no se sabe. */
export type StepState = "done" | "todo" | "waiting" | "unknown";

export interface FirstStep {
  id: FirstStepId;
  title: string;
  detail: string | null;
  state: StepState;
  optional: boolean;
  agent: AgentId;
  actionLabel: string;
  /** Pantalla que abre, o el mensaje que deja escrito en el chat. */
  action: { href: string } | { draft: string };
}

export interface Checklist {
  steps: FirstStep[];
  next: FirstStep | null;
  done: number;
  total: number;
  complete: boolean;
  anyKnown: boolean;
  settled: boolean;
}

const state = (value: boolean | null): StepState =>
  value === null ? "unknown" : value ? "done" : "todo";

function bankStep(sig: AccountSignals): FirstStep {
  const base = {
    id: "cuenta" as const,
    title: "Cuenta lista",
    optional: false,
    agent: "banco" as const,
    actionLabel: "Revisar mi cuenta",
    action: { href: "/conectores" },
  };
  const b = sig.bank;
  if (b === null) return { ...base, detail: null, state: "unknown" };
  if (b === "none" || b === "activa")
    return {
      ...base,
      detail: b === "activa" ? "Activa: tus cobros llegan a tu cuenta." : null,
      state: "done",
    };
  if (b === "rechazada")
    return {
      ...base,
      detail: "El banco la rechazó. Revisa la CLABE y el titular.",
      state: "todo",
    };
  return { ...base, detail: BANK_PENDING_LINE, state: "waiting" };
}

/** Los pasos con su estado (cuatro, o cinco con el de WhatsApp), y cuál sigue. */
export function firstSteps(
  sig: AccountSignals,
  v: Pick<Vocab, "client" | "clients"> = NEUTRAL,
): Checklist {
  const first = sig.clients?.firstName ?? null;
  const clients = sig.clients === null ? null : sig.clients.count > 0;
  const steps: FirstStep[] = [
    bankStep(sig),
    {
      id: "cliente",
      title: `Agrega tu primer ${v.client}`,
      detail: null,
      state: state(clients),
      optional: false,
      agent: "quien",
      actionLabel: `Agregar a mi primer ${v.client}`,
      action: { href: "/pacientes?nuevo=1&luego=cobrar" },
    },
    {
      id: "cita",
      title: "Agenda y cobra tu primera cita",
      detail: null,
      state: state(sig.charges === null ? null : sig.charges.approved),
      optional: false,
      agent: "agenda",
      actionLabel: "Agendar mi primera cita",
      action: {
        draft: first
          ? `Agenda a ${first} mañana a las 10 y mándale su cobro`
          : "Agenda una cita mañana a las 10 y manda su cobro",
      },
    },
    ...(sig.clientChannel === "window"
      ? [
          {
            id: "whatsapp" as const,
            title: `Pídele a tu ${v.client} que te escriba por WhatsApp`,
            detail: `Solo mientras WhatsApp aprueba las plantillas: el equipo puede escribirle si tu ${v.client} te escribió en las últimas 24 horas.`,
            state: state(sig.charges === null ? null : sig.charges.answered),
            optional: false,
            agent: "recordatorio" as const,
            actionLabel: `Ver mis ${v.clients}`,
            action: { href: "/pacientes" },
          },
        ]
      : []),
    {
      id: "calendario",
      title: "Conecta tu calendario",
      detail: null,
      state: state(sig.calendar),
      optional: true,
      agent: "agenda",
      actionLabel: "Conectar mi calendario",
      action: { href: "/conectores" },
    },
  ];
  const required = steps.filter((s) => !s.optional);
  const done = required.filter((s) => s.state === "done").length;
  const complete = done === required.length;
  const next = complete
    ? null
    : (required.find((s) => s.state === "todo") ??
      steps.find((s) => s.optional && s.state === "todo") ??
      null);
  for (const s of steps)
    if (s.state === "done" && s.id !== "cuenta") s.detail = null;
  return {
    steps,
    next,
    done,
    total: required.length,
    complete,
    anyKnown: steps.some((s) => s.state !== "unknown"),
    settled: required.every((s) => s.state !== "unknown"),
  };
}

/** Lo que se guarda en este navegador (solo comodidad, no el avance). */
export interface FirstStepsPrefs {
  dismissed: boolean;
  collapsed: boolean;
}

export const DEFAULT_PREFS: FirstStepsPrefs = {
  dismissed: false,
  collapsed: false,
};

export type CardMode = "hidden" | "open" | "collapsed";

/** Cómo se ve la tarjeta: espera a saber todo para no asomarse en una cuenta lista. */
export function cardMode(list: Checklist, prefs: FirstStepsPrefs): CardMode {
  if (!list.settled || list.complete || prefs.dismissed) return "hidden";
  return prefs.collapsed ? "collapsed" : "open";
}

export function parsePrefs(raw: string | null): FirstStepsPrefs {
  if (!raw) return DEFAULT_PREFS;
  try {
    const v = JSON.parse(raw) as Partial<
      Record<keyof FirstStepsPrefs, unknown>
    >;
    return { dismissed: v.dismissed === true, collapsed: v.collapsed === true };
  } catch {
    return DEFAULT_PREFS;
  }
}

export const prefsKey = (operatorId: string) =>
  `encorto.primeros-pasos.${operatorId.replace(/[^\w.-]/g, "_")}`;

// ---------- Ideas del chat: de 1 a 3, según dónde va la cuenta (como la app)

export interface ChatShortcut {
  id: "aprobar" | "primera-cita" | "recordar" | "conectar" | "agenda";
  label: string;
  /** Texto que se deja en el cuadro (nunca se manda solo). */
  draft?: string;
  /** Pantalla que abre. */
  href?: string;
}

/**
 * En orden: algo por aprobar → primera cita (con pacientes y sin cobros) →
 * recordar a quien no ha pagado → «Mi agenda de hoy» si no hay nada más; el
 * calendario sin conectar se suma, nunca primero. Una señal que no se sabe no
 * activa su regla. Sin pacientes, el chat ya ofrece agregar el primero.
 */
export function chatShortcuts(sig: AccountSignals): ChatShortcut[] {
  const out: ChatShortcut[] = [];
  const clients = sig.clients?.count ?? null;
  if (sig.pending !== null && sig.pending > 0)
    out.push({
      id: "aprobar",
      label: `Revisar lo pendiente · ${sig.pending}`,
      href: "/planes",
    });
  if (clients !== null && clients > 0 && sig.charges?.any === false) {
    const first = sig.clients?.firstName;
    out.push({
      id: "primera-cita",
      label: "Agenda tu primera cita",
      draft: first
        ? `Agenda a ${first} mañana a las 10`
        : "Agenda una cita mañana a las 10",
    });
  }
  if (sig.charges && sig.charges.unpaid > 0)
    out.push({
      id: "recordar",
      label: "Recuérdale a quien no ha pagado",
      draft: "Recuérdale a quien no ha pagado",
    });
  const settled =
    sig.pending !== null && clients !== null && sig.charges !== null;
  if (out.length === 0 && settled)
    out.push({ id: "agenda", label: "Mi agenda de hoy", href: "/agenda" });
  if (sig.calendar === false && out.length > 0)
    out.push({
      id: "conectar",
      label: "Conectar mi calendario",
      href: "/conectores",
    });
  return out.slice(0, 3);
}
