// Códigos de «Entrar con Google» del simulador (VITE_API_MOCK=1 y pruebas).
// Tienen la forma real (43 caracteres) pero no salen de Google. Archivo
// aparte y mínimo para que el login no arrastre el simulador al bundle.

/** Cualquier texto → código con la forma del servidor. */
export function googleCodeFor(label: string): string {
  return label
    .replace(/[^A-Za-z0-9_-]/g, "_")
    .slice(0, 43)
    .padEnd(43, "_");
}

/** Entra a la operadora de demo. Otro código = cuenta nueva (scope signup). */
export const MOCK_GOOGLE_OPERATOR = googleCodeFor("demo");
