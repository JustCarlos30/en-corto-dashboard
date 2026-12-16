// El Feed: una sola lista de lo que «cae». Se arma con lo que ya existe:
// pagos confirmados (/payments), cobros y su estado (/charges), recordatorios
// mandados (pasos `remind` hechos en /plans), pedidos de pacientes por aprobar
// y los avisos de pacientes de esta sesión (`patient.alert`, que el backend no
// guarda). No hay un endpoint de feed: el orden y las frases son de aquí.
// Mismas reglas que la app móvil (src/lib/feed.ts de en-corto-mobile).

import type { Charge, Payment, Plan } from "../api/types";
import type { AgentId } from "./agents";
import { describeAlert, type PatientAlert } from "./alerts";
import { NEUTRAL, type Vocab } from "./business";
import { formatMoney } from "./format";
import { plainText } from "./team";

/** Quién del equipo firma cada aviso de paciente en el Feed. */
const ALERT_AGENT: Partial<Record<PatientAlert["kind"], AgentId>> = {
  move_requested: "agenda",
  patient_unreachable: "recordatorio",
  payment_unanswered: "recordatorio",
  appointment_unconfirmed: "recordatorio",
};
export type FeedKind =
  | "paid"
  | "charge-sent"
  | "charge-expired"
  | "charge-rejected"
  | "charge-cancelled"
  | "charge-unknown"
  | "reminder"
  | "move-request"
  | "alert";

export type FeedTone = "ok" | "wait" | "bad" | "off";

export interface FeedItem {
  id: string;
  at: string;
  kind: FeedKind;
  title: string;
  text: string;
  tone: FeedTone;
  agent: AgentId;
  /** A dónde lleva (ruta del dashboard). */
  to: string;
  /** Solo los avisos de la sesión: si ya lo vio. */
  unseen?: boolean;
}

const CHARGE: Partial<
  Record<Charge["status"], { kind: FeedKind; title: string; tone: FeedTone }>
> = {
  offered: { kind: "charge-sent", title: "Cobro enviado", tone: "wait" },
  sending: { kind: "charge-sent", title: "Cobro enviado", tone: "wait" },
  pending: { kind: "charge-sent", title: "Cobro enviado", tone: "wait" },
  expired: { kind: "charge-expired", title: "Cobro vencido", tone: "bad" },
  rejected: { kind: "charge-rejected", title: "Cobro rechazado", tone: "bad" },
  cancelled: {
    kind: "charge-cancelled",
    title: "Cobro cancelado",
    tone: "off",
  },
  unknown: {
    kind: "charge-unknown",
    title: "No sabemos si llegó el cobro",
    tone: "bad",
  },
};

/** Cuándo «cayó» lo que dice el estado del cobro (la mejor hora que hay). */
function chargeAt(c: Charge): string {
  if (c.status === "expired" && c.expiresAt) return c.expiresAt;
  return c.approvedAt ?? c.createdAt;
}

const ALERT_TONE = { ok: "ok", warn: "wait", info: "off" } as const;

export interface FeedInput {
  payments: readonly Payment[];
  charges: readonly Charge[];
  plans: readonly Plan[];
  alerts: readonly PatientAlert[];
  /** Para no mostrar pedidos de pacientes ya vencidos. */
  now: number;
  /** Fecha y hora ya formateadas (así este módulo no depende de la zona). */
  when: (iso: string) => string;
  /** La palabra del giro («paciente», «alumno»…); sin giro, «cliente». */
  client?: string;
}

export function buildFeed({
  payments,
  charges,
  plans,
  alerts,
  now,
  when,
  client = "cliente",
}: FeedInput): FeedItem[] {
  const byCharge = new Map(charges.map((c) => [c.id, c]));
  const items: FeedItem[] = [];

  for (const p of payments)
    items.push({
      id: `paid-${p.chargeId}`,
      at: p.verifiedAt,
      kind: "paid",
      title: "¡Ya cayó!",
      text: `${p.alias} pagó ${formatMoney(p.amountMinor)}${p.concept ? ` · ${p.concept}` : ""}`,
      tone: "ok",
      agent: "banco",
      to: `/cobros/${p.chargeId}`,
    });

  for (const c of charges) {
    const look = CHARGE[c.status];
    // `verified` ya va como pago; `draft` todavía no sale a ningún lado.
    if (!look) continue;
    items.push({
      id: `charge-${c.id}`,
      at: chargeAt(c),
      kind: look.kind,
      title: look.title,
      text: `${c.patient.alias} · ${formatMoney(c.amountMinor)} · cita del ${when(c.appointmentAt)}`,
      tone: look.tone,
      agent: "encorto",
      to: `/cobros/${c.id}`,
    });
  }

  for (const p of plans) {
    if (
      p.source === "patient" &&
      p.status === "pending" &&
      Date.parse(p.expiresAt) > now
    ) {
      items.push({
        id: `move-${p.id}`,
        at: p.createdAt,
        kind: "move-request",
        title: `Un ${client} quiere cambiar su cita`,
        text: plainText(
          p.steps[0]?.summary ?? `Un ${client} pidió otro horario.`,
        ),
        tone: "wait",
        agent: "agenda",
        to: "/planes",
      });
    }
    for (const st of p.steps) {
      if (st.kind !== "remind" || st.state !== "done") continue;
      items.push({
        id: `remind-${p.id}-${st.n}`,
        at: p.createdAt,
        kind: "reminder",
        title: /^Programado para/.test(st.result ?? "")
          ? "Recordatorio programado"
          : "Recordatorio enviado",
        text: plainText(st.summary),
        tone: "off",
        agent: "recordatorio",
        to: "/historial",
      });
    }
  }

  for (const a of alerts) {
    const view = describeAlert(a, byCharge.get(a.chargeId), {
      money: formatMoney,
      when,
    });
    items.push({
      id: `alert-${a.key}`,
      at: a.at,
      kind: "alert",
      title: view.title,
      text: view.detail,
      tone: ALERT_TONE[view.tone],
      agent: ALERT_AGENT[a.kind] ?? "quien",
      to: view.to,
      unseen: !a.read,
    });
  }

  const seen = new Set<string>();
  return items
    .filter((i) => {
      if (seen.has(i.id)) return false;
      seen.add(i.id);
      return true;
    })
    .sort((a, b) => b.at.localeCompare(a.at));
}

export type FeedFilter = "todo" | "pagos" | "cobros" | "pacientes";

/** Los filtros del Feed; el último se llama como el giro («Pacientes», «Alumnos»…). */
export function feedFilters(
  v: Pick<Vocab, "Clients"> = NEUTRAL,
): { value: FeedFilter; label: string }[] {
  return [
    { value: "todo", label: "Todo" },
    { value: "pagos", label: "Pagos" },
    { value: "cobros", label: "Cobros" },
    { value: "pacientes", label: v.Clients },
  ];
}

export function filterFeed(
  items: readonly FeedItem[],
  f: FeedFilter,
): FeedItem[] {
  if (f === "todo") return [...items];
  if (f === "pagos") return items.filter((i) => i.kind === "paid");
  if (f === "cobros")
    return items.filter(
      (i) => i.kind.startsWith("charge-") || i.kind === "reminder",
    );
  return items.filter((i) => i.kind === "alert" || i.kind === "move-request");
}
