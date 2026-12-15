// La preferencia de tema de este navegador. Si es «el del sistema», sigue los
// cambios del sistema mientras la pestaña está abierta.
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  applyTheme,
  loadThemePref,
  type Scheme,
  saveThemePref,
  type ThemePref,
} from "../lib/theme";

interface ThemeApi {
  pref: ThemePref;
  scheme: Scheme;
  setPref: (pref: ThemePref) => void;
}

const ThemeContext = createContext<ThemeApi | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [pref, setPrefState] = useState<ThemePref>(() => loadThemePref());
  const [scheme, setScheme] = useState<Scheme>(() => applyTheme(pref));

  useEffect(() => {
    setScheme(applyTheme(pref));
    if (pref !== "system") return;
    let query: MediaQueryList | undefined;
    try {
      query = window.matchMedia?.("(prefers-color-scheme: light)");
    } catch {
      return;
    }
    if (!query?.addEventListener) return;
    const onChange = () => setScheme(applyTheme("system"));
    query.addEventListener("change", onChange);
    return () => query?.removeEventListener("change", onChange);
  }, [pref]);

  const setPref = useCallback((next: ThemePref) => {
    saveThemePref(next);
    setPrefState(next);
  }, []);

  const value = useMemo(
    () => ({ pref, scheme, setPref }),
    [pref, scheme, setPref],
  );
  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}

export function useTheme(): ThemeApi {
  const value = useContext(ThemeContext);
  if (!value) throw new Error("Falta ThemeProvider");
  return value;
}
