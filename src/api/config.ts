// Configuración del cliente. Solo lo que empieza con VITE_ llega al navegador.
//
// - VITE_API_URL: origen del backend (sin /v1). Vacío = mismo origen.
// - VITE_API_MOCK: "1" usa el simulador en el navegador; "0" lo apaga.
//
// En producción (`pnpm build`) el simulador solo se enciende con
// VITE_API_MOCK=1: sin variables, el dashboard servido en /app/ del api usa el
// mismo origen (/v1) con la cookie del panel. En `pnpm dev` sin VITE_API_URL el
// simulador sigue siendo el modo por omisión, para trabajar sin backend.

export interface ApiEnv {
  VITE_API_URL?: string;
  VITE_API_MOCK?: string;
  /** true en `pnpm dev` (y en las pruebas); false en `pnpm build`. */
  DEV: boolean;
}

export interface ApiConfig {
  /** Origen del api normalizado, sin barra final; "" = mismo origen. */
  url: string;
  mock: boolean;
}

export function resolveApiConfig(env: ApiEnv): ApiConfig {
  const url = (env.VITE_API_URL ?? "").trim().replace(/\/+$/, "");
  const raw = env.VITE_API_MOCK;
  const mock = raw === "1" || (env.DEV && raw !== "0" && url === "");
  return { url, mock };
}

const config = resolveApiConfig({
  VITE_API_URL: import.meta.env.VITE_API_URL,
  VITE_API_MOCK: import.meta.env.VITE_API_MOCK,
  DEV: import.meta.env.DEV,
});

export const API_MOCK = config.mock;

export function apiOrigin(): string {
  if (API_MOCK || config.url === "") return window.location.origin;
  return new URL(config.url, window.location.href).origin;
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
