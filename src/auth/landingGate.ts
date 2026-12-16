// Visitantes nuevos a la landing. Quien abre /app/ en producción sin sesión,
// sin venir de la landing y sin estar a media entrada con Google, conoce
// primero En Corto en https://en-corto.com/. El botón «Entra al panel» de la
// landing trae `?entrar=1`: desde ahí (y desde que alguien entró o cerró
// sesión) la marca `ec.vio-landing` lleva directo al login.
//
// Corre antes de pintar nada (main.tsx), de forma síncrona. Nunca rebota a
// quien tiene sesión ni a quien vuelve de Google (#login=…) o de conectar el
// calendario (#conexion=…).

export const LANDING_URL = "https://en-corto.com/";
/** Solo aquí rebota: en local, en pruebas y en cualquier otro host, nunca. */
export const PANEL_HOST = "api.en-corto.com";
export const SAW_LANDING_KEY = "ec.vio-landing";
export const ENTRAR_PARAM = "entrar";

const LANDING_ORIGINS = ["https://en-corto.com", "https://www.en-corto.com"];
/** Lo que trae la URL a media entrada: la vuelta de Google y de los conectores. */
const LOGIN_PARAMS = ["login", "code", "state", "error", "conexion"];

/** localStorage, o null si el navegador no deja usarlo. */
export function landingStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Marca que ya vio la landing (o ya entró); devuelve si se pudo guardar. */
export function rememberLanding(
  storage: Storage | null = landingStorage(),
): boolean {
  try {
    if (!storage) return false;
    storage.setItem(SAW_LANDING_KEY, "1");
    return true;
  } catch {
    return false;
  }
}

function sawLanding(storage: Storage | null): boolean {
  try {
    return storage?.getItem(SAW_LANDING_KEY) === "1";
  } catch {
    return false;
  }
}

function fromLandingReferrer(referrer: string): boolean {
  return LANDING_ORIGINS.some(
    (origin) => referrer === origin || referrer.startsWith(`${origin}/`),
  );
}

function isLoginUrl(search: string, hash: string): boolean {
  const query = new URLSearchParams(search);
  const fragment = new URLSearchParams(hash.replace(/^#/, ""));
  return LOGIN_PARAMS.some((name) => query.has(name) || fragment.has(name));
}

export interface GateEnv {
  location: Pick<Location, "hostname" | "pathname" | "search" | "hash">;
  history: Pick<History, "replaceState">;
  referrer: string;
  storage: Storage | null;
  /** Hay refresh token guardado (TokenStore.hasSession()). */
  hasSession: boolean;
  replace: (url: string) => void;
}

/**
 * Decide si el visitante va a la landing. Devuelve true si ya se mandó
 * (location.replace) y no hay que arrancar la app.
 */
export function sendVisitorToLanding(env: GateEnv): boolean {
  const { location, history } = env;
  const query = new URLSearchParams(location.search);
  const entrar = query.has(ENTRAR_PARAM);

  if (entrar || fromLandingReferrer(env.referrer)) {
    const saved = rememberLanding(env.storage);
    // Sin almacenamiento la marca no sobrevive: se deja `entrar` en la URL
    // para que recargar no la rebote.
    if (entrar && saved) {
      query.delete(ENTRAR_PARAM);
      const rest = query.toString();
      history.replaceState(
        null,
        "",
        `${location.pathname}${rest ? `?${rest}` : ""}${location.hash}`,
      );
    }
    return false;
  }

  if (location.hostname !== PANEL_HOST) return false;
  if (env.hasSession) return false;
  if (isLoginUrl(location.search, location.hash)) return false;
  if (sawLanding(env.storage)) return false;

  env.replace(LANDING_URL);
  return true;
}
