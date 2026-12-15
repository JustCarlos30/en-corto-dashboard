// Estado de la sesión. Dos modos:
// - cookie: el dashboard vive en el origen del api y usa la cookie del panel.
// - bearer: teléfono → código por WhatsApp → par de tokens (ver api/tokens.ts).
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { ApiError, errorMessage, unwrap } from "../api/client";
import type { Me, TokenPair } from "../api/types";
import { useRuntime } from "../app/context";

export type AuthState =
  | { status: "booting" }
  | { status: "offline"; message: string }
  | { status: "anon"; notice?: string }
  | { status: "signup" }
  | { status: "operator"; me: Me; mode: "bearer" | "cookie" };

interface AuthApi {
  state: AuthState;
  requestOtp: (
    phone: string,
  ) => Promise<{ resendAfterSeconds: number; testCode?: string }>;
  verifyOtp: (phone: string, code: string) => Promise<void>;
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

export function AuthProvider({ children }: { children: ReactNode }) {
  const runtime = useRuntime();
  const { api, auth, tokens } = runtime;
  const [state, setState] = useState<AuthState>({ status: "booting" });
  const [attempt, setAttempt] = useState(0);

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

  useEffect(
    () =>
      runtime.onAuthLost(() => {
        setState((current) =>
          current.status === "booting" || current.status === "anon"
            ? current
            : {
                status: "anon",
                notice: "Tu sesión terminó. Vuelve a entrar con tu número.",
              },
        );
      }),
    [runtime],
  );

  const value = useMemo<AuthApi>(
    () => ({
      state,
      async requestOtp(phone) {
        const data = await unwrap(api.POST("/auth/otp", { body: { phone } }));
        return {
          resendAfterSeconds: data.resendAfterSeconds,
          testCode: data.testCode,
        };
      },
      async verifyOtp(phone, code) {
        const pair = await unwrap(
          api.POST("/auth/otp/verify", {
            body: { phone, code, deviceLabel: deviceLabel() },
          }),
        );
        tokens.set(pair);
        await enterWithTokens(pair.scope);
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
        setState({ status: "anon", notice: "Cerraste sesión." });
      },
      retry: () => {
        setState({ status: "booting" });
        setAttempt((n) => n + 1);
      },
    }),
    [state, api, auth, tokens, runtime, enterWithTokens],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
