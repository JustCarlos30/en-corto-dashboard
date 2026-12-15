// Entrar con Google (ADR 0020 del backend), solo para cuentas ya vinculadas:
// POST /login/start (mismo origen) → { url } de Google → navegar. Con
// `return: "app"` el callback vuelve a /app/ (o /app/#login=…).

/** Lo que el servidor manda al volver de Google (#login=…); nunca un secreto. */
const LOGIN_OUTCOMES: Record<string, string> = {
  "revisa-whatsapp":
    "Esa cuenta de Google todavía no está vinculada. Si te escribimos por WhatsApp para confirmarla, responde ahí; si no, entra con tu número y tu código.",
  // El servidor del camino único ya no confirma por WhatsApp: manda esto.
  "no-vinculada":
    "Esa cuenta de Google no está vinculada a ninguna cuenta de En Corto. Entra con tu número y tu código.",
  "sin-vincular":
    "Esa cuenta de Google no está vinculada a ninguna cuenta de En Corto. Entra con tu número y tu código.",
  "ya-vinculada":
    "Esa cuenta de Google ya está vinculada a otra operadora. Usa otra cuenta.",
  "sin-verificar":
    "Tu correo de Google no está verificado. Verifícalo en Google o usa otra cuenta.",
  vencido: "El intento venció o volvió en otro navegador. Vuelve a intentarlo.",
  error: "Google no completó el inicio de sesión. Vuelve a intentarlo.",
  limite: "Demasiados intentos. Espera un minuto y vuelve a intentarlo.",
};

/** Mensaje para un resultado; con código, la confirmación de WhatsApp debe traer el mismo. */
export function outcomeMessage(outcome: string, code?: string): string | null {
  if (outcome === "revisa-whatsapp" && code)
    return `Te escribimos por WhatsApp para confirmar tu cuenta de Google. Responde ahí solo si el código del mensaje es ${code}; si no, entra con tu número y tu código.`;
  return Object.hasOwn(LOGIN_OUTCOMES, outcome)
    ? (LOGIN_OUTCOMES[outcome] ?? null)
    : null;
}

/**
 * Lee `#login=<resultado>[&codigo=NNNN]`, limpia el hash y devuelve el mensaje.
 * Un hash ajeno no se toca.
 */
export function takeLoginOutcome(
  loc: Pick<Location, "hash" | "pathname" | "search"> = window.location,
  hist: Pick<History, "replaceState"> = window.history,
): string | null {
  const match = /^#login=([a-z-]+)(?:&codigo=(\d{4}))?$/.exec(loc.hash);
  if (!match) return null;
  hist.replaceState(null, "", `${loc.pathname}${loc.search}`);
  return outcomeMessage(match[1] ?? "", match[2]);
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
    if (response.status === 429) {
      const seconds = Number(response.headers.get("retry-after"));
      const wait =
        Number.isSafeInteger(seconds) && seconds > 0
          ? `${seconds} segundos`
          : "un minuto";
      return `Demasiados intentos. Espera ${wait} y vuelve a intentarlo.`;
    }
    if (response.status === 404)
      return "Entrar con Google no está activado en este consultorio.";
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
