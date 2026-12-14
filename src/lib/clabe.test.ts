import { describe, expect, it } from "vitest";
import { checkClabe, clabeCheckDigit, clabeError } from "./clabe";

// CLABE de ejemplo pública (Banxico): 032180000118359719.
const VALID = "032180000118359719";

describe("CLABE", () => {
  it("calcula el dígito verificador con pesos 3, 7, 1", () => {
    expect(clabeCheckDigit(VALID.slice(0, 17))).toBe(9);
    expect(clabeCheckDigit("00218001234567890")).toBe(6);
  });

  it("acepta una CLABE válida aunque venga con espacios o guiones", () => {
    expect(checkClabe(VALID)).toEqual({ ok: true, clabe: VALID });
    expect(checkClabe("032 180 00011835971 9").ok).toBe(true);
    expect(checkClabe("032-180-000118359719").ok).toBe(true);
  });

  it("rechaza longitud o caracteres incorrectos", () => {
    expect(checkClabe("03218000011835971")).toEqual({
      ok: false,
      reason: "formato",
    });
    expect(checkClabe("0321800001183597190")).toEqual({
      ok: false,
      reason: "formato",
    });
    expect(checkClabe("03218000011835971a")).toEqual({
      ok: false,
      reason: "formato",
    });
  });

  it("rechaza un dígito verificador incorrecto", () => {
    expect(checkClabe("032180000118359718")).toEqual({
      ok: false,
      reason: "verificador",
    });
    expect(clabeError("032180000118359718")).toMatch(/no es válida/);
  });

  it("detecta un dígito cambiado en medio", () => {
    expect(checkClabe("032180000118359619").ok).toBe(false);
  });

  it("da un mensaje claro por cada problema", () => {
    expect(clabeError("123")).toBe("La CLABE tiene 18 dígitos.");
    expect(clabeError(VALID)).toBeNull();
  });
});
