// El trabajo del equipo visto como proceso: quién hace cada paso y en qué va.
// Sale solo de lo que la API ya da (los pasos de un plan y su estado); no se
// inventa actividad. Los pasos seguidos del mismo tipo se juntan para que
// «cobra mis citas de hoy» no sea una lista de doce renglones iguales.
import type { Plan, PlanStep } from "../api/types";
import { type AgentId, agentForStep } from "./agents";

/**
 * - `wait`: espera el «sí» de la operadora.
 * - `live`: ya salió y sigue en curso (mandado y esperando al banco, programado,
 *   o el worker lo está ejecutando).
 * - `ok`: hecho. · `bad`: no se hizo. · `off`: omitido, rechazado o vencido.
 */
export type StepTone = "wait" | "live" | "ok" | "bad" | "off";

type Step = Pick<PlanStep, "kind" | "state" | "result" | "chargeState">;
export type ChargeState = NonNullable<PlanStep["chargeState"]>;

const isCharge = (step: Step) =>
  step.kind === "charge" || step.kind === "chargeNew";

/** Sin `chargeState` (backend de antes) un cobro hecho solo quedó mandado. */
const WAITING_LABEL = "Mandado, esperando al banco";

/**
 * En qué va HOY el cobro de un paso hecho (D37): `waiting` sigue en curso;
 * pagado, confirmado o asistió ya quedó; cancelado, vencido o faltó, no.
 */
export function chargeTone(status: ChargeState["status"]): StepTone {
  if (status === "waiting") return "live";
  if (status === "paid" || status === "confirmed" || status === "attended")
    return "ok";
  return "off";
}

/** La etiqueta de un cobro hecho: la del servidor o, sin ella, «Mandado…». */
export function chargeLabel(step: Pick<Step, "chargeState">): string {
  return step.chargeState?.label || WAITING_LABEL;
}
const isScheduled = (step: Step) => /^Programado para/.test(step.result ?? "");

/** Con `running`, el plan ya se aprobó y el worker va paso por paso. */
export function stepTone(
  step: Step,
  planStatus: Plan["status"] = "pending",
  running = false,
): StepTone {
  if (step.state === "failed") return "bad";
  if (step.state === "skipped") return "off";
  if (step.state === "pending") {
    if (running) return "live";
    return planStatus === "pending" ? "wait" : "off";
  }
  // Un cobro «hecho» se lee por su estado de hoy; sin él, solo quedó mandado
  // (cuenta cuando el banco confirma).
  if (isCharge(step))
    return step.chargeState ? chargeTone(step.chargeState.status) : "live";
  return isScheduled(step) ? "live" : "ok";
}

/** En qué va un paso, en palabras; vacío cuando la marca ya lo dice. */
export function stepNote(
  step: Step,
  planStatus: Plan["status"] = "pending",
  running = false,
): string {
  if (step.state === "failed") return "No se hizo";
  if (step.state === "skipped") return "Omitido";
  if (step.state === "pending") {
    if (running) return "Haciéndolo…";
    if (planStatus === "pending") return "";
    return planStatus === "rejected" ? "Rechazado" : "No se hizo";
  }
  if (isCharge(step)) return chargeLabel(step);
  return isScheduled(step) ? (step.result as string).replace(/\*/g, "") : "";
}

const CHARGE = ["cobro CoDi", "cobros CoDi"] as const;
const NOUNS: Record<PlanStep["kind"], readonly [string, string]> = {
  // El cobro a un cliente nuevo se nombra igual que cualquier cobro.
  charge: CHARGE,
  chargeNew: CHARGE,
  remind: ["recordatorio", "recordatorios"],
  move: ["cambio de cita", "cambios de cita"],
  event: ["cita nueva", "citas nuevas"],
  attendance: ["asistencia", "asistencias"],
  patient: ["cliente nuevo", "clientes nuevos"],
  remember: ["dato para recordar", "datos para recordar"],
  message: ["mensaje", "mensajes"],
  cancel: ["cobro por cancelar", "cobros por cancelar"],
};

/** «1 cobro CoDi», «12 cobros CoDi». Un tipo que no conocemos es «paso». */
export function stepCount(kind: PlanStep["kind"], n: number): string {
  const [one, many] = NOUNS[kind] ?? ["paso", "pasos"];
  return `${n} ${n === 1 ? one : many}`;
}

export interface StepGroup<S extends Step = PlanStep> {
  key: string;
  agent: AgentId;
  kind: PlanStep["kind"];
  steps: S[];
}

/** A partir de cuántos pasos seguidos del mismo tipo se muestran plegados. */
export const FOLD_FROM = 4;

/** Junta los pasos seguidos que se nombran igual (mismo sustantivo). */
export function groupSteps<S extends Step & { n: number }>(
  steps: readonly S[],
): StepGroup<S>[] {
  const out: StepGroup<S>[] = [];
  for (const st of steps) {
    const last = out[out.length - 1];
    const same =
      last &&
      (last.kind === st.kind ||
        (NOUNS[last.kind] !== undefined &&
          NOUNS[last.kind] === NOUNS[st.kind]));
    if (same) last.steps.push(st);
    else
      out.push({
        key: `g${st.n}`,
        agent: agentForStep(st).id,
        kind: st.kind,
        steps: [st],
      });
  }
  return out;
}

const WORST: readonly StepTone[] = ["bad", "live", "wait", "ok", "off"];

/** El estado de un grupo es el de su paso que más pide atención. */
export function groupTone(tones: readonly StepTone[]): StepTone {
  for (const t of WORST) if (tones.includes(t)) return t;
  return "off";
}

/** «11 mandados, esperando al banco · 1 no se hizo»: cuántos van en cada estado. */
export function groupNote(notes: readonly string[]): string {
  const counts = new Map<string, number>();
  for (const n of notes) if (n) counts.set(n, (counts.get(n) ?? 0) + 1);
  if (counts.size === 0) return "";
  if (counts.size === 1 && [...counts.values()][0] === notes.length)
    return [...counts.keys()][0] as string;
  return [...counts.entries()]
    .map(
      ([label, n]) => `${n} ${label.charAt(0).toLowerCase()}${label.slice(1)}`,
    )
    .join(" · ");
}
