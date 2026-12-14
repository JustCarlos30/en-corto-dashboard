import { describe, expect, it } from "vitest";
import type { Plan } from "../api/types";
import {
  approvalBody,
  isPlanOpen,
  selectAll,
  toggleStep,
} from "./planSelection";

const plan: Plan = {
  id: "p1",
  status: "pending",
  source: "assistant",
  createdAt: "2026-12-14T10:00:00Z",
  expiresAt: "2026-12-14T11:00:00Z",
  steps: [
    { n: 1, kind: "remind", summary: "Recordar a Luis", state: "pending" },
    { n: 2, kind: "charge", summary: "Cobrar a Ana", state: "done" },
    { n: 3, kind: "charge", summary: "Cobrar a Marta", state: "pending" },
  ],
};

describe("selección de pasos del plan", () => {
  it("empieza con todos los pendientes y no deja elegir pasos ya hechos", () => {
    const all = selectAll(plan);
    expect([...all]).toEqual([1, 3]);
    expect(toggleStep(all, plan, 2)).toBe(all);
  });

  it("aprobar todo manda el cuerpo vacío", () => {
    expect(approvalBody(plan, "all", new Set())).toEqual({});
  });

  it("aprobar seleccionados manda solo esos números, en orden", () => {
    let selection = selectAll(plan);
    selection = toggleStep(selection, plan, 1);
    expect(approvalBody(plan, "selected", selection)).toEqual({ steps: [3] });
    selection = toggleStep(selection, plan, 1);
    expect(approvalBody(plan, "selected", selection)).toEqual({
      steps: [1, 3],
    });
  });

  it("sin selección no hay nada que aprobar", () => {
    expect(approvalBody(plan, "selected", new Set())).toBeNull();
    expect(approvalBody(plan, "selected", new Set([2]))).toBeNull();
  });

  it("un plan sin pasos pendientes no se aprueba", () => {
    const done: Plan = {
      ...plan,
      steps: plan.steps.map((s) => ({ ...s, state: "done" as const })),
    };
    expect(approvalBody(done, "all", new Set())).toBeNull();
  });

  it("solo está abierto si está pendiente y no venció", () => {
    const before = new Date("2026-12-14T10:30:00Z").getTime();
    const after = new Date("2026-12-14T11:00:01Z").getTime();
    expect(isPlanOpen(plan, before)).toBe(true);
    expect(isPlanOpen(plan, after)).toBe(false);
    expect(isPlanOpen({ ...plan, status: "rejected" }, before)).toBe(false);
  });
});
