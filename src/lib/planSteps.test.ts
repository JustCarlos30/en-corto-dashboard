import { describe, expect, it } from "vitest";
import {
  attendanceStep,
  canMove,
  chargeStep,
  eventStep,
  hasSeparators,
  isFuture,
  messageStep,
  moveStep,
  mxInstant,
  mxSlot,
  plusHour,
  remindStep,
  validDayTime,
} from "./planSteps";

describe("pasos de POST /plans", () => {
  it("cobrar usa el teléfono, pesos con 2 decimales y fecha con zona", () => {
    expect(
      chargeStep({
        command: "Cobrar",
        phone: "5598765432",
        amountMinor: 55_000,
        appointmentAt: "2026-12-15T10:00:00-06:00",
        concept: " Consulta ",
      }),
    ).toBe("Cobrar 5598765432 | 550.00 | 2026-12-15T10:00:00-06:00 | Consulta");
  });

  it("agrega el anticipo como quinto campo", () => {
    expect(
      chargeStep({
        command: "Cita",
        phone: "5598765432",
        amountMinor: 55_050,
        appointmentAt: "2026-12-15T10:00:00-06:00",
        concept: "Consulta",
        depositMinor: 20_000,
      }),
    ).toBe(
      "Cita 5598765432 | 550.50 | 2026-12-15T10:00:00-06:00 | Consulta | anticipo 200.00",
    );
  });

  it("recordatorio, asistencia y evento", () => {
    expect(remindStep("abc123", "2026-12-15T09:00:00-06:00")).toBe(
      "Recordar abc123 | 2026-12-15T09:00:00-06:00",
    );
    expect(attendanceStep("abc123", "falto")).toBe("Asistencia abc123 | falto");
    expect(
      eventStep(
        "Consulta | Ana; López",
        "2026-12-15T10:00:00-06:00",
        "2026-12-15T11:00:00-06:00",
      ),
    ).toBe(
      "Evento Consulta Ana López | 2026-12-15T10:00:00-06:00 | 2026-12-15T11:00:00-06:00",
    );
  });

  it("detecta los separadores que rompen el formato del servidor", () => {
    expect(hasSeparators("a|b")).toBe(true);
    expect(hasSeparators("a;b")).toBe(true);
    expect(hasSeparators("Consulta")).toBe(false);
  });
});

describe("fechas de México", () => {
  it("arma instantes con -06:00 y valida día y hora", () => {
    expect(mxInstant("2026-12-15", "10:00")).toBe("2026-12-15T10:00:00-06:00");
    expect(validDayTime("2026-12-15", "10:00")).toBe(true);
    expect(validDayTime("2026-02-30", "10:00")).toBe(false);
    expect(validDayTime("2026-12-15", "25:00")).toBe(false);
    expect(validDayTime("", "")).toBe(false);
  });

  it("mxSlot da día y hora de CDMX (UTC-6) y suma minutos", () => {
    const now = new Date("2026-12-15T03:55:00Z"); // 21:55 del día 14 en CDMX
    expect(mxSlot(now)).toEqual({ day: "2026-12-14", time: "21:55" });
    expect(mxSlot(now, 10)).toEqual({ day: "2026-12-14", time: "22:05" });
    expect(mxSlot(now, 125)).toEqual({ day: "2026-12-15", time: "00:00" });
  });

  it("plusHour cruza la medianoche", () => {
    expect(plusHour("2026-12-14", "23:30")).toBe("2026-12-15T00:30:00-06:00");
  });

  it("isFuture compara contra ahora", () => {
    const now = new Date("2026-12-15T12:00:00Z");
    expect(isFuture("2026-12-15T07:00:00-06:00", now)).toBe(true);
    expect(isFuture("2026-12-15T05:00:00-06:00", now)).toBe(false);
  });
});

describe("Mover y Mensaje", () => {
  it("arma las líneas que entiende el servidor", () => {
    expect(moveStep("a1b2c3d4e5f60718", "2026-12-17T12:00:00-06:00")).toBe(
      "Mover a1b2c3d4e5f60718 | 2026-12-17T12:00:00-06:00",
    );
    expect(messageStep("5500000000", "  Hola, ¿te queda bien a las 5? ")).toBe(
      "Mensaje 5500000000 | Hola, ¿te queda bien a las 5?",
    );
  });

  it("una cita se puede mover salvo cancelada, cerrada o con cobro dudoso", () => {
    const ok = (status: string, attendance = "scheduled") =>
      canMove({ status, attendance });
    for (const status of [
      "offered",
      "pending",
      "expired",
      "rejected",
      "verified",
    ])
      expect(ok(status)).toBe(true);
    for (const status of ["draft", "sending", "unknown", "cancelled"])
      expect(ok(status)).toBe(false);
    expect(ok("verified", "attended")).toBe(false);
    expect(ok("pending", "missed")).toBe(false);
    expect(ok("pending", "cancelled")).toBe(false);
  });
});
