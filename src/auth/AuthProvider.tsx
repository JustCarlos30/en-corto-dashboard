// Estado de la sesión. Dos modos:
// - cookie: el dashboard vive en el origen del api y usa la cookie del panel.
// - bearer: Entrar con Google → código de un solo uso → par de tokens (ver
//   api/tokens.ts).
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ApiError, errorMessage, unwrap } from "../api/client";
import type { Me, TokenPair } from "../api/types";
import { useRuntime } from "../app/context";
import {
  exchangeFailureMessage,
  type LoginReturn,
  takeLoginReturn,
} from "./google";
import { rememberLanding } from "./landingGate";
import { PASSWORD_OTHER, passwordFailureMessage } from "./password";

export type AuthState =
  | { status: "booting" }
  | { status: "offline"; message: string }
  | { status: "anon"; notice?: string }
  | { status: "signup" }
  | { status: "operator"; me: Me; mode: "bearer" | "cookie" };

interface AuthApi {
  state: AuthState;
  /** Canjea el código de Entrar con Google (una sola vez por código). */
  signInWithGoogleCode: (code: string) => Promise<void>;
  /** Entrar con correo y contraseña; devuelve el mensaje de error o null si entró. */
  signInWithPassword: (
    email: string,
    password: string,
  ) => Promise<string | null>;
  /** Después de confirmar el alta: rota el par (scope operator) y carga /me. */
  finishSignup: () => Promise<void>;
  setMe: (me: Me) => void;
  logout: () => Promise<void>;
  retry: () => void;
}

const AuthContext = createContext<AuthApi | null>(null);

export function useAuth(): AuthApi {
  const value = useContext(AuthContext);
  if (!value) throw new Error("Falta AuthProvider");
  return value;
}

/** La sesión si hay AuthProvider arriba (null en piezas montadas sueltas). */
export function useOptionalAuth(): AuthApi | null {
  return useContext(AuthContext);
}

/** Sesión de operadora ya resuelta (las vistas solo existen con ella). */
export function useMe(): Me {
  const { state } = useAuth();
  if (state.status !== "operator") throw new Error("Sin sesión de operadora");
  return state.me;
}

function deviceLabel(): string {
  const ua = navigator.userAgent;
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /Firefox\//.test(ua)
      ? "Firefox"
      : /Chrome\//.test(ua)
        ? "Chrome"
        : /Safari\//.test(ua)
          ? "Safari"
          : "Navegador";
  return `Dashboard · ${browser}`;
}

type ExchangeResult =
  | { ok: true; scope: TokenPair["scope"] }
  | { ok: false; message: string };

export function AuthProvider({ children }: { children: ReactNode }) {
  const runtime = useRuntime();
  const { api, auth, tokens } = runtime;
  const [state, setState] = useState<AuthState>({ status: "booting" });
  const [attempt, setAttempt] = useState(0);
  // Lo que trajo el regreso de Google. Se lee una sola vez (borra el hash) y
  // vive en el ref para que los efectos dobles de StrictMode no lo pierdan.
  const loginReturn = useRef<LoginReturn | null | undefined>(undefined);
  // Un código sirve una vez: cada código se canjea a lo más una vez.
  const exchanges = useRef(new Map<string, Promise<ExchangeResult>>());

  const exchangeCode = useCallback(
    (code: string): Promise<ExchangeResult> => {
      let pending = exchanges.current.get(code);
      if (!pending) {
        pending = (async (): Promise<ExchangeResult> => {
          try {
            const { data, response } = await api.POST("/auth/google/exchange", {
              body: { code, deviceLabel: deviceLabel() },
            });
            if (!data || !response.ok) {
              const retry = Number(response.headers.get("retry-after"));
              return {
                ok: false,
                message: exchangeFailureMessage(response.status, retry),
              };
            }
            tokens.set(data);
            return { ok: true, scope: data.scope };
          } catch {
            return { ok: false, message: exchangeFailureMessage(0) };
          }
        })();
        exchanges.current.set(code, pending);
      }
      return pending;
    },
    [api, tokens],
  );

  const enterWithTokens = useCallback(
    async (scope: TokenPair["scope"]) => {
      if (scope === "signup") {
        setState({ status: "signup" });
        return;
      }
      const me = await unwrap(api.GET("/me"));
      setState({ status: "operator", me, mode: "bearer" });
    },
    [api],
  );

  // Arranque: refresh guardado → bearer; si no, cookie del panel; si no, entrar.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` reintenta el arranque.
  useEffect(() => {
    let cancelled = false;
    async function boot() {
      try {
        if (loginReturn.current === undefined)
          loginReturn.current = takeLoginReturn();
        const back = attempt === 0 ? loginReturn.current : null;
        if (back?.kind === "outcome")
          return setState({ status: "anon", notice: back.message });
        if (back?.kind === "code") {
          const result = await exchangeCode(back.code);
          if (cancelled) return;
          if (!result.ok)
            return setState({ status: "anon", notice: result.message });
          return await enterWithTokens(result.scope);
        }
        if (tokens.hasSession()) {
          const ok = await auth.refresh();
          if (cancelled) return;
          if (ok && tokens.scope) return await enterWithTokens(tokens.scope);
          setState({ status: "anon" });
          return;
        }
        if (runtime.cookieCapable) {
          const { data, response } = await api.GET("/me");
          if (cancelled) return;
          if (data)
            return setState({ status: "operator", me: data, mode: "cookie" });
          if (response.status >= 500) throw new Error(String(response.status));
        }
        setState({ status: "anon" });
      } catch (cause) {
        if (cancelled) return;
        if (cause instanceof ApiError && cause.status === 401)
          return setState({ status: "anon" });
        setState({ status: "offline", message: errorMessage(cause) });
      }
    }
    void boot();
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  // Quien ya entró (o está dando de alta su cuenta) no vuelve a ver la landing
  // al abrir /app/ en otra pestaña: va directo al login.
  useEffect(() => {
    if (state.status === "operator" || state.status === "signup")
      rememberLanding();
  }, [state.status]);

  useEffect(
    () =>
      runtime.onAuthLost(() => {
        setState((current) =>
          current.status === "booting" || current.status === "anon"
            ? current
            : {
                status: "anon",
                notice: "Tu sesión terminó. Entra de nuevo con Google.",
              },
        );
      }),
    [runtime],
  );

  const value = useMemo<AuthApi>(
    () => ({
      state,
      async signInWithGoogleCode(code) {
        setState({ status: "booting" });
        try {
          const result = await exchangeCode(code);
          if (!result.ok)
            return setState({ status: "anon", notice: result.message });
          await enterWithTokens(result.scope);
        } catch (cause) {
          setState({ status: "offline", message: errorMessage(cause) });
        }
      },
      async signInWithPassword(email, password) {
        let pair: TokenPair;
        try {
          const { data, response } = await api.POST("/auth/password", {
            body: { email, password, deviceLabel: deviceLabel() },
          });
          if (!data || !response.ok)
            return passwordFailureMessage(response.status);
          pair = data;
        } catch {
          return PASSWORD_OTHER;
        }
        // Misma ruta que Google: guardar el par y entrar según el scope.
        tokens.set(pair);
        setState({ status: "booting" });
        try {
          await enterWithTokens(pair.scope);
        } catch (cause) {
          setState({ status: "offline", message: errorMessage(cause) });
        }
        return null;
      },
      async finishSignup() {
        const ok = await auth.refresh();
        if (!ok) return;
        await enterWithTokens(tokens.scope ?? "operator");
      },
      setMe(me) {
        setState((current) =>
          current.status === "operator" ? { ...current, me } : current,
        );
      },
      async logout() {
        if (state.status === "operator" && state.mode === "cookie") {
          // La cookie solo la borra el servidor: si falla, la sesión sigue
          // abierta y se avisa en vez de decir que se cerró.
          await runtime.endCookieSession();
        } else {
          try {
            await api.POST("/auth/logout");
          } catch {
            // Sin red: igual se borra la sesión local.
          }
        }
        tokens.clear();
        // Al cerrar sesión se queda en el login, no en la landing.
        rememberLanding();
        setState({ status: "anon", notice: "Cerraste sesión." });
      },
      retry: () => {
        setState({ status: "booting" });
        setAttempt((n) => n + 1);
      },
    }),
    [state, api, auth, tokens, runtime, enterWithTokens, exchangeCode],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
