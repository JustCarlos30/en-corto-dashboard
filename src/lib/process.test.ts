import { describe, expect, it } from "vitest";
import {
  groupNote,
  groupSteps,
  groupTone,
  stepCount,
  stepNote,
  stepTone,
} from "./process";

const step = (
  n: number,
  kind: "charge" | "chargeNew" | "remind" | "patient",
  state: "pending" | "done" | "failed" | "skipped" = "pending",
  result?: string,
) => ({ n, kind, state, result, summary: `paso ${n}` });

describe("el proceso del equipo", () => {
  it("un paso por aprobar espera; ya aprobado y en ejecución, está en curso", () => {
    expect(stepTone(step(1, "charge"))).toBe("wait");
    expect(stepTone(step(1, "charge"), "pending", true)).toBe("live");
    expect(stepNote(step(1, "charge"), "pending", true)).toBe("Haciéndolo…");
  });

  it("un cobro mandado sigue en curso hasta que el banco confirma", () => {
    const sent = step(1, "charge", "done");
    expect(stepTone(sent, "done")).toBe("live");
    expect(stepNote(sent, "done")).toBe("Mandado, esperando al banco");
  });

  it("un recordatorio hecho queda hecho; programado, sigue en curso", () => {
    expect(stepTone(step(1, "remind", "done"), "done")).toBe("ok");
    expect(stepNote(step(1, "remind", "done"), "done")).toBe("");
    const later = step(1, "remind", "done", "Programado para 18:00");
    expect(stepTone(later, "done")).toBe("live");
    expect(stepNote(later, "done")).toBe("Programado para 18:00");
  });

  it("lo que no se aprobó no se hizo", () => {
    expect(stepTone(step(1, "charge"), "rejected")).toBe("off");
    expect(stepNote(step(1, "charge"), "rejected")).toBe("Rechazado");
    expect(stepNote(step(1, "charge"), "expired")).toBe("No se hizo");
    expect(stepTone(step(1, "charge", "failed"), "done")).toBe("bad");
  });

  it("junta los pasos seguidos del mismo tipo y los cuenta", () => {
    const groups = groupSteps([
      step(1, "patient"),
      step(2, "charge"),
      step(3, "chargeNew"),
      step(4, "charge"),
      step(5, "remind"),
    ]);
    expect(groups.map((g) => g.steps.length)).toEqual([1, 3, 1]);
    expect(groups.map((g) => g.agent)).toEqual([
      "quien",
      "encorto",
      "recordatorio",
    ]);
    expect(stepCount("charge", 12)).toBe("12 cobros CoDi");
    expect(stepCount("remind", 1)).toBe("1 recordatorio");
  });

  it("el grupo toma el estado que más pide atención y resume cuántos van", () => {
    expect(groupTone(["ok", "live", "ok"])).toBe("live");
    expect(groupTone(["ok", "bad", "live"])).toBe("bad");
    expect(groupNote(["", ""])).toBe("");
    expect(groupNote(["Mandado, esperando al banco", "No se hizo", ""])).toBe(
      "1 mandado, esperando al banco · 1 no se hizo",
    );
  });
});
