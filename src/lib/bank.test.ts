import { describe, expect, it } from "vitest";
import type { BankStatus } from "../api/types";
import { chargeMode } from "./bank";

const NOT_ACTIVE: BankStatus[] = [
  "por-registrar",
  "registrando",
  "pendiente",
  "pendiente-manual",
  "rechazada",
];

describe("modo prueba o solo asistencia: nunca los dos", () => {
  it("sin CLABE activa y con cobro permitido: modo prueba", () => {
    for (const status of NOT_ACTIVE) {
      expect(chargeMode({ canCharge: true, bank: { status } })).toBe("test");
      // Un servidor de antes sin canCharge también cobra.
      expect(chargeMode({ bank: { status } })).toBe("test");
    }
  });

  it("con canCharge false: el aviso de siempre, no el de modo prueba", () => {
    for (const status of NOT_ACTIVE)
      expect(chargeMode({ canCharge: false, bank: { status } })).toBe(
        "blocked",
      );
  });

  it("CLABE activa, sin banco propio o sin sesión: ninguno", () => {
    expect(chargeMode({ canCharge: true, bank: { status: "activa" } })).toBe(
      null,
    );
    expect(chargeMode({ canCharge: true })).toBe(null);
    expect(chargeMode(null)).toBe(null);
  });
});
