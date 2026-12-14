// Configuración del cliente. Solo lo que empieza con VITE_ llega al navegador.
//
// - VITE_API_URL: origen del backend (sin /v1). Vacío = mismo origen.
// - VITE_API_MOCK: "1" usa el simulador en el navegador; "0" lo apaga.
//   Si no hay VITE_API_URL y no se pide "0", se usa el simulador.
const rawUrl = (import.meta.env.VITE_API_URL ?? "").trim().replace(/\/+$/, "");
const rawMock = import.meta.env.VITE_API_MOCK;

export const API_MOCK = rawMock === "1" || (rawMock !== "0" && rawUrl === "");

export function apiOrigin(): string {
  if (API_MOCK || rawUrl === "") return window.location.origin;
  return new URL(rawUrl, window.location.href).origin;
}

/** Base de las rutas del contrato (servers: /v1). */
export function apiBase(): string {
  return `${apiOrigin()}/v1`;
}

/**
 * La cookie del panel solo existe en el origen del api. Si el dashboard se
 * sirve ahí mismo, se manda con `credentials: "include"`.
 */
export function sameOriginApi(): boolean {
  return !API_MOCK && apiOrigin() === window.location.origin;
}
