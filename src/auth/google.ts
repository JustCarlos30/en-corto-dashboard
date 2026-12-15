// Entrar con Google (D19 del backend): es la única forma de entrar.
// POST /login/start (mismo origen) → { url } de Google → navegar. Con
// `return: "app"` el callback vuelve a /app/#login=ok&code=… (o #login=<motivo>)
// y el código se canjea en POST /v1/auth/google/exchange (ver AuthProvider).

/** Lo que el servidor manda al volver de Google (#login=…); nunca un secreto. */
const LOGIN_OUTCOMES: Record<string, string> = {
  "no-vinculada":
    "Esa cuenta de Google no tiene acceso a En Corto. Prueba con otra cuenta.",
  "sin-verificar":
    "Tu correo de Google no está verificado. Verifícalo en Google o usa otra cuenta.",
  vencido: "Se venció el intento. Entra de nuevo.",
  error: "Google no completó el inicio de sesión. Entra de nuevo.",
  limite: "Demasiados intentos. Espera un minuto y vuelve a intentarlo.",
};

/** Cuando el servidor manda un motivo que esta versión no conoce. */
const UNKNOWN_OUTCOME = LOGIN_OUTCOMES.error as string;

export const GOOGLE_UNAVAILABLE =
  "Entrar con Google no está disponible en este servidor por ahora.";

export type LoginReturn =
  | { kind: "code"; code: string }
  | { kind: "outcome"; message: string };

/**
 * Lee `#login=…` al volver de Google y borra el hash enseguida (el código es
 * de un solo uso y no debe quedarse en la barra ni en el historial). Un hash
 * ajeno no se toca.
 */
export function takeLoginReturn(
  loc: Pick<Location, "hash" | "pathname" | "search"> = window.location,
  hist: Pick<History, "replaceState"> = window.history,
): LoginReturn | null {
  const match = /^#login=([a-z-]+)(?:&code=([A-Za-z0-9_-]{43}))?$/.exec(
    loc.hash,
  );
  if (!match) return null;
  hist.replaceState(null, "", `${loc.pathname}${loc.search}`);
  const [, outcome = "", code] = match;
  if (outcome === "ok" && code) return { kind: "code", code };
  const known = Object.hasOwn(LOGIN_OUTCOMES, outcome)
    ? LOGIN_OUTCOMES[outcome]
    : undefined;
  return { kind: "outcome", message: known ?? UNKNOWN_OUTCOME };
}

function waitText(seconds: number | undefined): string {
  return seconds && Number.isSafeInteger(seconds) && seconds > 0
    ? `${seconds} segundos`
    : "un minuto";
}

/** Mensaje cuando el canje del código falla (HTTP `status`; 0 = sin red). */
export function exchangeFailureMessage(
  status: number,
  retryAfter?: number,
): string {
  if (status === 0)
    return "No pudimos conectar con En Corto. Revisa tu internet y entra de nuevo.";
  if (status === 401 || status === 400)
    return "Se venció el intento. Entra de nuevo.";
  if (status === 429)
    return `Demasiados intentos. Espera ${waitText(retryAfter)} y vuelve a intentarlo.`;
  if (status === 501) return GOOGLE_UNAVAILABLE;
  return "Algo falló de nuestro lado. Entra de nuevo en un momento.";
}

export interface GoogleDeps {
  fetch?: typeof fetch;
  assign?: (url: string) => void;
}

/**
 * Pide la URL de Google y navega. Devuelve el mensaje a mostrar si no se pudo
 * (null si ya se está navegando a Google).
 */
export async function startGoogleLogin(
  deps: GoogleDeps = {},
): Promise<string | null> {
  const doFetch = deps.fetch ?? window.fetch.bind(window);
  const assign = deps.assign ?? ((url: string) => window.location.assign(url));
  try {
    const response = await doFetch("/login/start", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ return: "app" }),
    });
    if (response.status === 429)
      return `Demasiados intentos. Espera ${waitText(Number(response.headers.get("retry-after")))} y vuelve a intentarlo.`;
    if (response.status === 404 || response.status === 501)
      return GOOGLE_UNAVAILABLE;
    if (!response.ok) throw new Error();
    const { url } = (await response.json()) as { url?: unknown };
    if (
      typeof url !== "string" ||
      !url.startsWith("https://accounts.google.com/")
    )
      throw new Error();
    assign(url);
    return null;
  } catch {
    return "No pudimos conectar con Google. Vuelve a intentarlo.";
  }
}
