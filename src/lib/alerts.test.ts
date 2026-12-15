import { describe, expect, it } from "vitest";
import { ALERT_KINDS, describeAlert, isAlertKind } from "./alerts";

const fmt = {
  money: (m: number) => `$${m / 100}`,
  when: (iso: string) => iso.slice(0, 10),
};
const charge = {
  patient: { id: "p1", alias: "Ana López", phoneLast4: "5432" },
  amountMinor: 55_000,
  appointmentAt: "2026-12-15T10:00:00-06:00",
};

describe("avisos de pacientes", () => {
  it("reconoce los tipos del contrato e ignora los demás", () => {
    expect(ALERT_KINDS).toHaveLength(9);
    expect(isAlertKind("patient_unreachable")).toBe(true);
    expect(isAlertKind("payment_unanswered")).toBe(true);
    expect(isAlertKind("move_requested")).toBe(true);
    expect(isAlertKind("algo_nuevo")).toBe(false);
    expect(isAlertKind(undefined)).toBe(false);
  });

  it("todos los tipos tienen título, detalle y destino", () => {
    for (const kind of ALERT_KINDS) {
      const view = describeAlert({ kind, chargeId: "c1" }, charge, fmt);
      expect(view.title.length).toBeGreaterThan(5);
      expect(view.detail).toContain("");
      expect(view.to).toMatch(/^\/(cobros|planes)/);
    }
  });

  it("el cambio de cita con plan lleva al plan; sin plan, a la cita y a escribirle", () => {
    const withPlan = describeAlert(
      { kind: "move_requested", chargeId: "c1", planId: "plan_2" },
      charge,
      fmt,
    );
    expect(withPlan.to).toBe("/planes");
    expect(withPlan.title).toContain("Ana López");
    const without = describeAlert(
      { kind: "move_requested", chargeId: "c1" },
      charge,
      fmt,
    );
    expect(without.to).toBe("/cobros/c1");
    expect(without.canWrite).toBe(true);
    expect(without.detail).toMatch(/Escríbele/);
  });

  it("sin el cobro a la mano no inventa nombres", () => {
    const view = describeAlert(
      { kind: "patient_message", chargeId: "c9" },
      undefined,
      fmt,
    );
    expect(view.title).toBe("Un paciente te escribió");
  });

  it("un cobro enviado no se vende como pagado", () => {
    const view = describeAlert(
      { kind: "payment_sent", chargeId: "c1" },
      charge,
      fmt,
    );
    expect(view.detail).toMatch(/cuando el banco lo confirme/);
    expect(view.detail).toContain("$550");
  });

  it("no pude escribirle y cobro sin pagar: qué pasó y qué sigue", () => {
    const off = describeAlert(
      { kind: "patient_unreachable", chargeId: "c1" },
      charge,
      fmt,
    );
    expect(off.title).toBe("No pude escribirle a Ana López");
    expect(off.detail).toMatch(
      /Revisa su WhatsApp y, si hace falta, escríbele tú\.$/,
    );
    expect(off.canWrite).toBe(true);
    expect(
      describeAlert(
        { kind: "patient_unreachable", chargeId: "c1" },
        undefined,
        fmt,
      ).title,
    ).toBe("No pude escribirle");
    const late = describeAlert(
      { kind: "payment_unanswered", chargeId: "c1" },
      charge,
      fmt,
    );
    expect(late.title).toBe("Cobro sin pagar");
    expect(late.detail).toBe(
      "El cobro CoDi de Ana López venció sin pagarse (cita del 2026-12-15). Decide si recordarle, cancelarlo o dejarlo así.",
    );
    expect(late.to).toBe("/cobros/c1");
  });
});
