// «El alma de tu equipo»: límites, validación y ejemplos del formulario.
// Los ejemplos son texto fijo calculado aquí: no se llama al modelo.
import { ApiError } from "../api/client";
import type { SoulInput, Treatment, Voice } from "../api/types";

export const INTRODUCTION_MAX = 160;
export const RULES_MAX = 600;

export const DEFAULT_SOUL: SoulInput = {
  voice: "cercana",
  treatment: "tu",
  introduction: "",
  rules: "",
};

export const VOICES: ReadonlyArray<{
  id: Voice;
  label: string;
  help: string;
}> = [
  { id: "cercana", label: "Cercana", help: "Cálida, como una conocida." },
  { id: "formal", label: "Formal", help: "Cortés y de consultorio." },
  { id: "directa", label: "Directa", help: "Breve y al grano." },
];

export const TREATMENTS: ReadonlyArray<{ id: Treatment; label: string }> = [
  { id: "tu", label: "Tú" },
  { id: "usted", label: "Usted" },
];

export const RULE_EXAMPLES = [
  "No agendo domingos",
  "Pido anticipo de $200",
  "Recuerda un día antes a las 8 pm",
];

/** Mensaje de ejemplo al paciente (confirmar su cita), según voz y trato. */
export function sampleMessage(
  voice: Voice,
  treatment: Treatment,
  name = "Ana",
): string {
  const usted = treatment === "usted";
  switch (voice) {
    case "cercana":
      return usted
        ? `Hola ${name}, qué gusto saludarla. Le escribo para confirmar su cita de mañana a las 10:00. ¿Me confirma si puede venir?`
        : `Hola ${name}, ¡qué gusto saludarte! Te escribo para confirmar tu cita de mañana a las 10:00. ¿Me confirmas si puedes venir?`;
    case "formal":
      return usted
        ? `Buen día, ${name}. Le escribo para confirmar su cita de mañana a las 10:00. Por favor, confirme su asistencia.`
        : `Buen día, ${name}. Te escribo para confirmar tu cita de mañana a las 10:00. Por favor, confirma tu asistencia.`;
    case "directa":
      return usted
        ? `${name}, su cita es mañana a las 10:00. ¿Viene? Responda sí o no.`
        : `${name}, tu cita es mañana a las 10:00. ¿Vienes? Responde sí o no.`;
  }
}

export interface SoulErrors {
  introduction?: string;
  rules?: string;
}

export function validateSoul(input: SoulInput): SoulErrors {
  const errors: SoulErrors = {};
  const intro = input.introduction.trim().length;
  const rules = input.rules.trim().length;
  if (intro > INTRODUCTION_MAX)
    errors.introduction = `La presentación pasa por ${intro - INTRODUCTION_MAX} caracteres (máximo ${INTRODUCTION_MAX}).`;
  if (rules > RULES_MAX)
    errors.rules = `Las reglas pasan por ${rules - RULES_MAX} caracteres (máximo ${RULES_MAX}).`;
  return errors;
}

/** Lo que se manda: textos sin espacios de más (reemplazo completo). */
export function normalizeSoul(input: SoulInput): SoulInput {
  return {
    voice: input.voice,
    treatment: input.treatment,
    introduction: input.introduction.trim(),
    rules: input.rules.trim(),
  };
}

export function sameSoul(a: SoulInput, b: SoulInput): boolean {
  const x = normalizeSoul(a);
  const y = normalizeSoul(b);
  return (
    x.voice === y.voice &&
    x.treatment === y.treatment &&
    x.introduction === y.introduction &&
    x.rules === y.rules
  );
}

/** El servidor aún no tiene `/v1/soul` (404). */
export function soulNotDeployed(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404;
}

/** Cuántas reglas hay escritas (una por línea, sin líneas vacías). */
export function countRules(rules: string): number {
  return rules.split("\n").filter((line) => line.trim() !== "").length;
}
