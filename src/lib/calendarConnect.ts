// Conectar Google Calendar con sesión bearer (DECISIONS D8). El cliente pide
// `connect` con `{ return: "web" }`, guarda `binding` (nunca en la URL), abre
// la `url` de Google y espera la vuelta fija
//   https://<origen>/app/#conexion=autorizado|cancelado|vencido&proveedor=…[&state=…&ticket=…]
// Con `autorizado` llama a `complete` con state + ticket + binding, desde la
// misma sesión y dentro de 5 minutos. Todo lo que no es red vive aquí, puro.
import { ApiError } from "../api/client";

export type ConnectionOutcome = "autorizado" | "cancelado" | "vencido";

export interface ConnectionReturn {
  outcome: ConnectionOutcome;
  provider: string;
  /** Solo con `autorizado`. */
  state?: string;
  ticket?: string;
}

const TOKEN = /^[A-Za-z0-9_-]{43}$/;

/** Lee `#conexion=…&proveedor=…[&state=…&ticket=…]`; null si no es de esto. */
export function parseConnectionHash(hash: string): ConnectionReturn | null {
  if (!hash.startsWith("#conexion=")) return null;
  const params = new URLSearchParams(hash.slice(1));
  const outcome = params.get("conexion");
  const provider = params.get("proveedor") ?? "";
  if (
    (outcome !== "autorizado" &&
      outcome !== "cancelado" &&
      outcome !== "vencido") ||
    !/^[a-z-]{1,40}$/.test(provider)
  )
    return null;
  const state = params.get("state");
  const ticket = params.get("ticket");
  if (outcome === "autorizado") {
    // Sin state y ticket válidos no hay nada que completar: se trata como vencido.
    if (!state || !ticket || !TOKEN.test(state) || !TOKEN.test(ticket))
      return { outcome: "vencido", provider };
    return { outcome, provider, state, ticket };
  }
  return { outcome, provider };
}

/** Lee la vuelta y limpia el hash de la barra de direcciones. */
export function takeConnectionReturn(
  loc: Pick<Location, "hash" | "pathname" | "search"> = window.location,
  hist: Pick<History, "replaceState"> = window.history,
): ConnectionReturn | null {
  const found = parseConnectionHash(loc.hash);
  if (!found) return null;
  hist.replaceState(null, "", `${loc.pathname}${loc.search}`);
  return found;
}

/** Tipo del mensaje que la ventana de Google manda a quien la abrió. */
export const POPUP_MESSAGE = "encorto.conexion";

/**
 * Si esta ventana la abrió el dashboard (popup) y trae la vuelta de Google,
 * se la pasa a quien la abrió (que tiene el `binding`) y se cierra. Devuelve
 * true si ya no hay nada que pintar aquí.
 */
export function relayConnectionToOpener(
  win: Pick<Window, "opener" | "location" | "history" | "close"> = window,
): boolean {
  const found = parseConnectionHash(win.location.hash);
  const opener = win.opener as Window | null;
  if (!found || !opener || opener === win) return false;
  try {
    opener.postMessage({ type: POPUP_MESSAGE, ...found }, win.location.origin);
  } catch {
    return false;
  }
  win.history.replaceState(
    null,
    "",
    `${win.location.pathname}${win.location.search}`,
  );
  win.close();
  return true;
}

/** Valida un mensaje de la ventana de Google: mismo origen, misma ventana, forma exacta. */
export function readPopupMessage(
  event: Pick<MessageEvent, "origin" | "source" | "data">,
  expected: { origin: string; source: unknown },
): ConnectionReturn | null {
  if (event.origin !== expected.origin) return null;
  if (!expected.source || event.source !== expected.source) return null;
  const data = event.data as Record<string, unknown> | null;
  if (!data || typeof data !== "object" || data.type !== POPUP_MESSAGE)
    return null;
  const { outcome, provider, state, ticket } = data as Record<string, unknown>;
  if (typeof outcome !== "string" || typeof provider !== "string") return null;
  const hash = new URLSearchParams({
    conexion: outcome,
    proveedor: provider,
    ...(typeof state === "string" ? { state } : {}),
    ...(typeof ticket === "string" ? { ticket } : {}),
  });
  return parseConnectionHash(`#${hash}`);
}

// --- Solicitud en curso (el `binding` vive en sessionStorage, no en la URL) ---

const PENDING_KEY = "encorto.calendar.pending";

export interface PendingConnect {
  provider: string;
  binding: string;
  expiresAt: string;
  /** Ruta a la que volver si la vuelta cae en otra pestaña o redirección. */
  from: string;
}

export function savePending(pending: PendingConnect): void {
  try {
    sessionStorage.setItem(PENDING_KEY, JSON.stringify(pending));
  } catch {
    // sin almacenamiento: solo sirve la ventana emergente
  }
}

export function loadPending(now: number = Date.now()): PendingConnect | null {
  try {
    const raw = sessionStorage.getItem(PENDING_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<PendingConnect>;
    if (
      typeof value.binding !== "string" ||
      !TOKEN.test(value.binding) ||
      typeof value.provider !== "string" ||
      typeof value.expiresAt !== "string" ||
      Date.parse(value.expiresAt) <= now
    )
      return null;
    return {
      provider: value.provider,
      binding: value.binding,
      expiresAt: value.expiresAt,
      from: typeof value.from === "string" ? value.from : "/ajustes",
    };
  } catch {
    return null;
  }
}

export function clearPending(): void {
  try {
    sessionStorage.removeItem(PENDING_KEY);
  } catch {
    // sin almacenamiento
  }
}

// --- Mensajes ---

export type FlowTone = "ok" | "info" | "error";
export interface FlowMessage {
  tone: FlowTone;
  text: string;
}

export const CONNECTED: FlowMessage = {
  tone: "ok",
  text: "Listo: Google Calendar quedó conectado.",
};

export function outcomeNotice(outcome: ConnectionOutcome): FlowMessage {
  return outcome === "cancelado"
    ? {
        tone: "info",
        text: "Cancelaste la autorización en Google, así que no conectamos nada. Puedes intentarlo otra vez.",
      }
    : {
        tone: "error",
        text: "La autorización venció o ya se usó. Vuelve a conectar desde el principio.",
      };
}

export const NO_PENDING: FlowMessage = {
  tone: "error",
  text: "No encontramos la solicitud de esta sesión (venció o se abrió en otro navegador). Vuelve a conectar desde aquí.",
};

export const POPUP_CLOSED: FlowMessage = {
  tone: "info",
  text: "Cerraste la ventana de Google. Si ya autorizaste, revisa abajo si quedó conectado; si no, vuelve a intentar.",
};

/** Error al empezar (`POST /connections/{provider}/connect`). */
export function connectErrorMessage(error: unknown): FlowMessage {
  if (error instanceof ApiError) {
    if (error.status === 409)
      return { tone: "info", text: "Google Calendar ya está conectado." };
    if (error.status === 501)
      return {
        tone: "error",
        text: "Las conexiones todavía no están activadas en este consultorio. Avísanos y lo activamos.",
      };
    if (error.status === 503)
      return {
        tone: "error",
        text: "No pudimos empezar la conexión por ahora. Intenta en un momento.",
      };
    if (error.status === 401)
      return {
        tone: "error",
        text: "Tu sesión terminó. Vuelve a entrar y conecta de nuevo.",
      };
    return { tone: "error", text: error.message };
  }
  return { tone: "error", text: "Algo falló. Intenta de nuevo." };
}

/** Error al terminar (`POST /connections/{provider}/complete`). */
export function completeErrorMessage(error: unknown): FlowMessage {
  if (error instanceof ApiError) {
    switch (error.status) {
      case 400:
        return {
          tone: "error",
          text: "La respuesta de Google llegó incompleta. Vuelve a conectar desde el principio.",
        };
      case 401:
        return {
          tone: "error",
          text: "Tu sesión terminó antes de terminar. Vuelve a entrar y conecta de nuevo.",
        };
      case 404:
        return { tone: "error", text: "Esa conexión no existe." };
      case 409:
        return {
          tone: "info",
          text: "Google Calendar ya estaba conectado, o esta sesión no puede terminar la conexión. Revisa abajo.",
        };
      case 422:
        return {
          tone: "error",
          text: "La autorización venció (dura 5 minutos), ya se usó o no es de esta sesión. Vuelve a conectar desde el principio.",
        };
      case 501:
        return {
          tone: "error",
          text: "Las conexiones todavía no están activadas en este consultorio. Avísanos y lo activamos.",
        };
      case 503:
        return {
          tone: "error",
          text: "Google no confirmó la conexión. Vuelve a conectar desde el principio.",
        };
      default:
        return { tone: "error", text: error.message };
    }
  }
  return { tone: "error", text: "Algo falló. Intenta de nuevo." };
}
