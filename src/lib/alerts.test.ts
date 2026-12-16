import { describe, expect, it } from "vitest";
import {
  ALERT_KINDS,
  chatDraftPath,
  describeAlert,
  isAlertKind,
  UNCONFIRMED_QUICK,
} from "./alerts";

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
    expect(ALERT_KINDS).toHaveLength(10);
    expect(isAlertKind("appointment_unconfirmed")).toBe(true);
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
    // Sin giro, palabras neutras; con el del consultorio, «paciente».
    expect(view.title).toBe("Un cliente te escribió");
    expect(
      describeAlert(
        { kind: "patient_message", chargeId: "c9" },
        undefined,
        fmt,
        "paciente",
      ).title,
    ).toBe("Un paciente te escribió");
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

describe("appointment_unconfirmed", () => {
  const at = "2026-12-14T23:00:00.000Z"; // 17:00 en México
  const unconfirmed = {
    kind: "appointment_unconfirmed",
    chargeId: "c1",
  } as const;

  it("dice «Cita sin confirmar» con el alias y la hora del aviso, y abre el cobro", () => {
    const v = describeAlert(
      { ...unconfirmed, alias: "Ana Pérez", appointmentAt: at },
      undefined,
      fmt,
    );
    expect(v.title).toBe("Cita sin confirmar");
    expect(v.detail).toBe("Ana Pérez no ha confirmado su cita de las 17:00.");
    expect(v.tone).toBe("warn");
    expect(v.to).toBe("/cobros/c1");
  });

  it("sin alias ni hora usa el cobro y, si tampoco, palabras neutras", () => {
    expect(describeAlert(unconfirmed, charge, fmt).detail).toBe(
      "Ana López no ha confirmado su cita de las 10:00.",
    );
    expect(describeAlert(unconfirmed, undefined, fmt).detail).toBe(
      "Tu cliente no ha confirmado su cita.",
    );
    expect(describeAlert(unconfirmed, undefined, fmt, "alumno").detail).toBe(
      "Tu alumno no ha confirmado su cita.",
    );
    expect(
      describeAlert({ ...unconfirmed, appointmentAt: "x" }, undefined, fmt)
        .detail,
    ).toBe("Tu cliente no ha confirmado su cita.");
  });

  it("ofrece tres atajos con las frases que el servidor entiende tal cual", () => {
    const v = describeAlert(unconfirmed, charge, fmt);
    expect(v.quick?.map((q) => [q.label, q.text])).toEqual([
      ["Recuérdale", "recuérdale"],
      ["Liberar el espacio", "libera el espacio"],
      ["Dejarla así", "déjala así"],
    ]);
    expect(UNCONFIRMED_QUICK).toHaveLength(3);
    expect(chatDraftPath("déjala así")).toBe(
      "/chat?texto=d%C3%A9jala%20as%C3%AD",
    );
    expect(
      describeAlert({ kind: "payment_sent", chargeId: "c1" }, charge, fmt)
        .quick,
    ).toBeUndefined();
  });
});
