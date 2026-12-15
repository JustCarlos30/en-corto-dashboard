// Apariencia: oscuro, claro o el del sistema. La preferencia vive en este
// navegador (localStorage, siempre con try/catch: puede no haber). La paleta se
// aplica con `data-theme` en <html>; los tokens están en styles.css.
export type ThemePref = "dark" | "light" | "system";
export type Scheme = "dark" | "light";

export const THEME_PREFS: { value: ThemePref; label: string; help: string }[] =
  [
    {
      value: "system",
      label: "El del sistema",
      help: "Sigue a tu computadora o teléfono.",
    },
    {
      value: "dark",
      label: "Oscuro",
      help: "El de siempre: lima sobre negro.",
    },
    { value: "light", label: "Claro", help: "Fondo claro, el mismo lima." },
  ];

export const DEFAULT_THEME_PREF: ThemePref = "system";
export const THEME_KEY = "encorto.theme";

/** Lo guardado → preferencia válida (lo desconocido, al sistema). */
export function parseThemePref(raw: unknown): ThemePref {
  return raw === "dark" || raw === "light" || raw === "system"
    ? raw
    : DEFAULT_THEME_PREF;
}

/** La paleta que se pinta. Sin dato del sistema, oscuro: la cara de la marca. */
export function resolveScheme(
  pref: ThemePref,
  systemPrefersLight: boolean | null | undefined,
): Scheme {
  if (pref === "dark" || pref === "light") return pref;
  return systemPrefersLight ? "light" : "dark";
}

export function loadThemePref(storage?: Pick<Storage, "getItem">): ThemePref {
  try {
    return parseThemePref((storage ?? localStorage).getItem(THEME_KEY));
  } catch {
    return DEFAULT_THEME_PREF;
  }
}

export function saveThemePref(
  pref: ThemePref,
  storage?: Pick<Storage, "setItem">,
): void {
  try {
    (storage ?? localStorage).setItem(THEME_KEY, pref);
  } catch {
    // sin almacenamiento: vale para esta visita
  }
}

function systemPrefersLight(): boolean {
  try {
    return (
      window.matchMedia?.("(prefers-color-scheme: light)").matches ?? false
    );
  } catch {
    return false;
  }
}

/** Pinta la paleta en <html> (y el color de la barra del navegador). */
export function applyTheme(pref: ThemePref, root = document.documentElement) {
  const scheme = resolveScheme(pref, systemPrefersLight());
  root.dataset.theme = scheme;
  root.style.colorScheme = scheme;
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", scheme === "light" ? "#f5f6ef" : "#0e0f0c");
  return scheme;
}
