// Lo que hace el equipo, armado solo con datos que la API ya da: los planes
// (con sus pasos y estados) y los pagos que confirmó el banco. No hay un
// historial de «tareas» en el backend: cada paso de un plan ES una tarea, y
// cada pago confirmado es trabajo de El Banco. La hora de un paso es la del
// plan (el backend no guarda la hora de cada paso). Mismos nombres y reglas que
// la app móvil (src/lib/team.ts de en-corto-mobile).
import type { Payment, Plan, PlanStep } from "../api/types";
import { AGENTS, type AgentId, agentForStep } from "./agents";
import { formatMoney } from "./format";
import { chargeLabel } from "./process";

export type AgentActivity = "escribiendo" | "propone" | "en-espera";

export interface AgentState {
  id: AgentId;
  activity: AgentActivity;
  /** Pasos por aprobar de este agente (0 si solo está escribiendo). */
  pending: number;
}

/** El orden del equipo arriba del chat: En Corto al centro, el resto alrededor. */
export const TEAM_ORDER: readonly AgentId[] = [
  "agenda",
  "recordatorio",
  "encorto",
  "banco",
  "memoria",
  "quien",
];

/** Quita las *negritas* de chat del servidor y el emoji del inicio. */
export function plainText(text: string): string {
  return text
    .replace(/\*/g, "")
    .replace(/^\p{Extended_Pictographic}\s*/u, "")
    .trim();
}

/**
 * Quién está trabajando ahora: En Corto «escribiendo» mientras espera su
 * respuesta, y cada agente con pasos por aprobar «propone». Los demás, en espera.
 * `now` decide si un plan pendiente ya venció (sin reloj de pared en pruebas).
 */
export function teamActivity(
  pendingPlans: readonly Plan[],
  waitingReply: boolean,
  now: number,
): AgentState[] {
  const counts = new Map<AgentId, number>();
  for (const p of pendingPlans) {
    if (p.status !== "pending" || Date.parse(p.expiresAt) <= now) continue;
    for (const st of p.steps) {
      if (st.state !== "pending") continue;
      const id = agentForStep(st).id;
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  }
  return TEAM_ORDER.map((id) => {
    const pending = counts.get(id) ?? 0;
    const activity: AgentActivity =
      id === "encorto" && waitingReply
        ? "escribiendo"
        : pending > 0
          ? "propone"
          : "en-espera";
    return { id, activity, pending };
  });
}

function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} y ${names[names.length - 1]}`;
}

/** La frase debajo del equipo. */
export function teamStatusLine(team: readonly AgentState[]): string {
  if (team.some((a) => a.activity === "escribiendo"))
    return "En Corto está escribiendo…";
  const busy = team.filter((a) => a.activity === "propone");
  const total = busy.reduce((n, a) => n + a.pending, 0);
  if (total === 0) return "Tu equipo está listo · ver lo que ha hecho";
  const names = busy.map((a) => AGENTS[a.id].name);
  return `${joinNames(names)} ${names.length === 1 ? "propone" : "proponen"} ${total} ${total === 1 ? "cosa" : "cosas"} · por aprobar`;
}

export type HistoryStatus = "done" | "pending" | "rejected" | "failed" | "off";

export interface HistoryTask {
  key: string;
  agent: AgentId;
  text: string;
  /** Lo que dijo el servidor al ejecutar (si hubo). */
  result?: string;
  status: HistoryStatus;
  label: string;
}

export interface HistoryEntry {
  key: string;
  at: string;
  /** Plan (con sus pasos) o pago confirmado por El Banco. */
  kind: "plan" | "payment";
  title: string;
  planId?: string;
  chargeId?: string;
  tasks: HistoryTask[];
}

const PLAN_TITLE: Record<Plan["status"], string> = {
  pending: "Por aprobar",
  done: "Aprobado",
  rejected: "Rechazado",
  expired: "Venció o se reemplazó",
};

const SOURCE: Record<Plan["source"], string> = {
  assistant: "Lo propuso tu equipo",
  app: "Lo armaste tú",
  patient: "Lo pidió un cliente",
};

const isCharge = (st: PlanStep) =>
  st.kind === "charge" || st.kind === "chargeNew";

function doneLabel(st: PlanStep): string {
  return isCharge(st) ? chargeLabel(st) : "Hecho";
}

/** Un cobro cancelado, vencido o al que faltó ya no cuenta como hecho. */
function doneStatus(st: PlanStep): HistoryStatus {
  const s = st.chargeState?.status;
  return isCharge(st) &&
    (s === "cancelled" || s === "expired" || s === "missed")
    ? "off"
    : "done";
}

function stepTask(plan: Plan, st: PlanStep): HistoryTask {
  const base = {
    key: `${plan.id}-${st.n}`,
    agent: agentForStep(st).id,
    text: plainText(st.summary),
  };
  const result = st.result ? plainText(st.result) : undefined;
  // Un paso que no se ejecutó toma el estado del plan (rechazado o vencido).
  if (st.state === "pending") {
    if (plan.status === "pending")
      return { ...base, status: "pending", label: "Por aprobar" };
    if (plan.status === "rejected")
      return { ...base, status: "rejected", label: "Rechazado" };
    return { ...base, status: "off", label: "No se hizo" };
  }
  if (st.state === "failed")
    return { ...base, result, status: "failed", label: "Falló" };
  if (st.state === "skipped")
    return { ...base, result, status: "off", label: "No se hizo" };
  return { ...base, result, status: doneStatus(st), label: doneLabel(st) };
}

/**
 * Todo lo que ha hecho el equipo, lo más reciente primero: cada plan con sus
 * pasos (cada uno con su agente) y cada pago confirmado por El Banco.
 */
export function teamHistory(
  plans: readonly Plan[],
  payments: readonly Payment[],
): HistoryEntry[] {
  const seen = new Set<string>();
  const entries: HistoryEntry[] = [];
  for (const p of plans) {
    if (seen.has(p.id)) continue;
    seen.add(p.id);
    entries.push({
      key: `plan-${p.id}`,
      at: p.createdAt,
      kind: "plan",
      title: `${PLAN_TITLE[p.status]} · ${SOURCE[p.source] ?? "Plan"}`,
      planId: p.id,
      tasks: p.steps.map((st) => stepTask(p, st)),
    });
  }
  for (const pay of payments) {
    const key = `pay-${pay.chargeId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    entries.push({
      key,
      at: pay.verifiedAt,
      kind: "payment",
      title: "¡Ya cayó!",
      chargeId: pay.chargeId,
      tasks: [
        {
          key,
          agent: "banco",
          text: `Confirmó con el banco el pago de ${pay.alias}: ${formatMoney(pay.amountMinor)}`,
          status: "done",
          label: "Confirmado",
        },
      ],
    });
  }
  return entries.sort((a, b) => b.at.localeCompare(a.at));
}

/** Cuántas tareas hizo cada agente (solo pasos hechos y pagos confirmados). */
export function doneByAgent(
  history: readonly HistoryEntry[],
): Partial<Record<AgentId, number>> {
  const out: Partial<Record<AgentId, number>> = {};
  for (const e of history)
    for (const t of e.tasks)
      if (t.status === "done") out[t.agent] = (out[t.agent] ?? 0) + 1;
  return out;
}

/** Solo las entradas en las que participó ese agente (con solo sus tareas). */
export function historyFor(
  history: readonly HistoryEntry[],
  agent: AgentId | null,
): HistoryEntry[] {
  if (!agent) return [...history];
  return history
    .map((e) => ({ ...e, tasks: e.tasks.filter((t) => t.agent === agent) }))
    .filter((e) => e.tasks.length > 0);
}
