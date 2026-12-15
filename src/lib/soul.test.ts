import { describe, expect, it } from "vitest";
import { ApiError } from "../api/client";
import {
  countRules,
  DEFAULT_SOUL,
  INTRODUCTION_MAX,
  normalizeSoul,
  RULES_MAX,
  sameSoul,
  sampleMessage,
  soulNotDeployed,
  validateSoul,
} from "./soul";

describe("validación de longitudes", () => {
  it("acepta justo el máximo y avisa por cuánto se pasa", () => {
    const ok = {
      ...DEFAULT_SOUL,
      introduction: "a".repeat(INTRODUCTION_MAX),
      rules: "b".repeat(RULES_MAX),
    };
    expect(validateSoul(ok)).toEqual({});
    const bad = validateSoul({
      ...DEFAULT_SOUL,
      introduction: "a".repeat(INTRODUCTION_MAX + 3),
      rules: "b".repeat(RULES_MAX + 1),
    });
    expect(bad.introduction).toMatch(/pasa por 3 caracteres/);
    expect(bad.rules).toMatch(/pasan por 1 caracteres/);
  });

  it("no cuenta los espacios de los extremos", () => {
    const padded = { ...DEFAULT_SOUL, introduction: `  ${"a".repeat(160)}  ` };
    expect(validateSoul(padded)).toEqual({});
    expect(normalizeSoul(padded).introduction).toHaveLength(160);
  });
});

describe("cambios y reglas", () => {
  it("compara sin espacios de más", () => {
    expect(sameSoul(DEFAULT_SOUL, { ...DEFAULT_SOUL, rules: "  " })).toBe(true);
    expect(
      sameSoul(DEFAULT_SOUL, { ...DEFAULT_SOUL, treatment: "usted" }),
    ).toBe(false);
  });
  it("cuenta una regla por línea no vacía", () => {
    expect(countRules("No agendo domingos\n\nPido anticipo\n")).toBe(2);
    expect(countRules("")).toBe(0);
  });
  it("reconoce el 404 de un servidor sin /soul", () => {
    expect(soulNotDeployed(new ApiError("not_found", "x", 404))).toBe(true);
    expect(soulNotDeployed(new ApiError("unavailable", "x", 503))).toBe(false);
    expect(soulNotDeployed(new Error("x"))).toBe(false);
  });
});

describe("mensaje de ejemplo", () => {
  it("cambia con la voz y con el trato", () => {
    const all = new Set<string>();
    for (const voice of ["cercana", "formal", "directa"] as const)
      for (const treatment of ["tu", "usted"] as const)
        all.add(sampleMessage(voice, treatment));
    expect(all.size).toBe(6);
    expect(sampleMessage("directa", "tu")).toMatch(/tu cita/);
    expect(sampleMessage("directa", "usted")).toMatch(/su cita/);
    expect(sampleMessage("cercana", "tu", "Luis")).toMatch(/^Hola Luis/);
  });
});
