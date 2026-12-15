import { describe, expect, it } from "vitest";
import type { Charge, Payment } from "../api/types";
import {
  dailyConfirmed,
  inPeriod,
  paymentsIn,
  periodStart,
  progressText,
  summarize,
} from "./finance";

// Martes 15 de diciembre de 2026 (días de México, UTC-6).
const TODAY = "2026-12-15";

const pay = (chargeId: string, at: string, amountMinor = 55000): Payment => ({
  chargeId,
  alias: chargeId,
  amountMinor,
  verifiedAt: at,
});

function charge(
  id: string,
  status: Charge["status"],
  appointmentAt: string,
  amountMinor = 55000,
): Charge {
  return {
    id,
    patient: { id: null, alias: id, phoneLast4: "0000" },
    amountMinor,
    concept: "Consulta",
    appointmentAt,
    status,
    attendance: "scheduled",
    createdAt: appointmentAt,
  };
}

const payments = [
  pay("a", "2026-12-15T16:00:00Z"),
  pay("b", "2026-12-14T16:00:00Z", 70000),
  pay("c", "2026-12-02T16:00:00Z"),
  pay("d", "2026-11-30T16:00:00Z"),
  // 23:30 de México del 15 ya es 16 en UTC: cuenta como del 15.
  pay("e", "2026-12-16T05:30:00Z", 10000),
];
const charges = [
  charge("a", "verified", "2026-12-15T16:00:00Z"),
  charge("f", "pending", "2026-12-15T20:00:00Z"),
  charge("g", "expired", "2026-12-10T20:00:00Z"),
  charge("h", "cancelled", "2026-12-15T20:00:00Z"),
  charge("i", "draft", "2026-12-15T20:00:00Z"),
  charge("j", "unknown", "2026-12-12T20:00:00Z"),
];

describe("Finanzas", () => {
  it("los periodos terminan hoy", () => {
    expect(periodStart("hoy", TODAY)).toBe(TODAY);
    expect(periodStart("semana", TODAY)).toBe("2026-12-09");
    expect(periodStart("mes", TODAY)).toBe("2026-12-01");
    expect(inPeriod("2026-11-30", "mes", TODAY)).toBe(false);
  });

  it("hoy: lo confirmado por el banco y «Van X de N»", () => {
    const s = summarize(payments, charges, "hoy", TODAY);
    expect(s.confirmedMinor).toBe(65000);
    expect(s.confirmedCount).toBe(2);
    // Cancelado y borrador no cuentan.
    expect(s.charges).toBe(2);
    expect(progressText(s)).toBe("Van 1 de 2");
    expect(s.waitingMinor).toBe(55000);
  });

  it("el mes: pagado, por caer y vencido", () => {
    const s = summarize(payments, charges, "mes", TODAY);
    expect(s.confirmedMinor).toBe(55000 + 70000 + 55000 + 10000);
    expect(s.charges).toBe(4);
    expect(s.paidCount).toBe(1);
    expect(s.waitingCount).toBe(2);
    expect(s.lostCount).toBe(1);
    expect(s.lostMinor).toBe(55000);
  });

  it("una cuenta vacía dice «Sin cobros todavía», no ceros", () => {
    expect(progressText(summarize([], [], "mes", TODAY))).toBe(
      "Sin cobros todavía",
    );
  });

  it("barras de los últimos 7 días, con hoy al final", () => {
    const bars = dailyConfirmed(payments, TODAY);
    expect(bars).toHaveLength(7);
    expect(bars.map((b) => b.label).join("")).toBe("MJVSDLM");
    expect(bars[6]).toEqual({ day: TODAY, label: "M", minor: 65000 });
    expect(bars[5]?.minor).toBe(70000);
    expect(bars[0]?.minor).toBe(0);
  });

  it("la lista del periodo va de lo más reciente a lo más viejo", () => {
    expect(
      paymentsIn(payments, "semana", TODAY).map((p) => p.chargeId),
    ).toEqual(["e", "a", "b"]);
  });
});
