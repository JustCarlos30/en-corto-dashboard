import { describe, expect, it } from "vitest";
import {
  type ChargeState,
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

describe("el paso de un cobro dice en qué va hoy (chargeState, D37)", () => {
  const LABELS: Record<ChargeState["status"], string> = {
    waiting: "Mandado, esperando al banco",
    paid: "Pagado, confirmado por el banco",
    confirmed: "Confirmó su asistencia",
    attended: "Asistió",
    missed: "No llegó",
    cancelled: "Cancelado",
    expired: "Venció",
  };
  const TONES: Record<ChargeState["status"], string> = {
    waiting: "live",
    paid: "ok",
    confirmed: "ok",
    attended: "ok",
    missed: "off",
    cancelled: "off",
    expired: "off",
  };
  const withState = (status: ChargeState["status"]) => ({
    ...step(1, "charge", "done", "📨 Le mandé a Juan su cita"),
    chargeState: { chargeId: "c1", status, label: LABELS[status] },
  });

  for (const status of Object.keys(LABELS) as ChargeState["status"][]) {
    it(`${status}: usa la etiqueta del servidor y su tono`, () => {
      expect(stepNote(withState(status), "done")).toBe(LABELS[status]);
      expect(stepTone(withState(status), "done")).toBe(TONES[status]);
    });
  }

  it("un cobro nuevo se lee igual que cualquier cobro", () => {
    const paid = {
      ...step(1, "chargeNew", "done"),
      chargeState: { chargeId: "c2", status: "paid" as const, label: "Pagado" },
    };
    expect(stepTone(paid, "done")).toBe("ok");
    expect(stepNote(paid, "done")).toBe("Pagado");
  });

  it("sin chargeState (backend de antes) sigue «Mandado, esperando al banco»", () => {
    expect(stepTone(step(1, "charge", "done"), "done")).toBe("live");
    expect(stepNote(step(1, "chargeNew", "done"), "done")).toBe(
      "Mandado, esperando al banco",
    );
  });

  it("el grupo deja de estar en curso cuando todos quedaron", () => {
    const tones = [withState("paid"), withState("confirmed")].map((st) =>
      stepTone(st, "done"),
    );
    expect(groupTone(tones)).toBe("ok");
    expect(
      groupNote(
        [withState("paid"), withState("waiting")].map((st) =>
          stepNote(st, "done"),
        ),
      ),
    ).toBe("1 pagado, confirmado por el banco · 1 mandado, esperando al banco");
  });
});
