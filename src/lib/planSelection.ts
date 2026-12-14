// Selección de pasos de un plan para aprobar. Solo los pasos `pending` se
// pueden elegir; aprobar todo manda el cuerpo vacío (el backend toma todos).
import type { Plan } from "../api/types";

export type Selection = ReadonlySet<number>;

export function selectablePlanSteps(plan: Plan): number[] {
  return plan.steps.filter((s) => s.state === "pending").map((s) => s.n);
}

export function toggleStep(
  selection: Selection,
  plan: Plan,
  n: number,
): Selection {
  if (!selectablePlanSteps(plan).includes(n)) return selection;
  const next = new Set(selection);
  if (next.has(n)) next.delete(n);
  else next.add(n);
  return next;
}

export function selectAll(plan: Plan): Selection {
  return new Set(selectablePlanSteps(plan));
}

export function isPlanOpen(plan: Plan, now: number = Date.now()): boolean {
  return plan.status === "pending" && new Date(plan.expiresAt).getTime() > now;
}

/**
 * Cuerpo de POST /plans/{id}/approve.
 * - `all` → sin `steps` (todos los pendientes).
 * - selección → números ordenados, solo de pasos pendientes (siempre
 *   explícitos, aunque sean todos). Vacía → null: no hay nada que aprobar y
 *   el botón debe estar deshabilitado.
 */
export function approvalBody(
  plan: Plan,
  mode: "all" | "selected",
  selection: Selection,
): { steps?: number[] } | null {
  const selectable = selectablePlanSteps(plan);
  if (selectable.length === 0) return null;
  if (mode === "all") return {};
  const steps = selectable.filter((n) => selection.has(n));
  return steps.length === 0 ? null : { steps };
}
