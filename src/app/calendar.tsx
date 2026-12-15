// Conectar el calendario desde el dashboard. Un solo flujo por pestaña: lo
// empieza cualquier tarjeta (onboarding o Ajustes) y lo termina esta pieza,
// venga la vuelta de la ventana emergente (postMessage) o de la redirección
// de página completa (#conexion=… en la URL). Ver lib/calendarConnect.ts.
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
import { useNavigate } from "react-router";
import { unwrap } from "../api/client";
import { useAuth } from "../auth/AuthProvider";
import {
  CONNECTED,
  type ConnectionReturn,
  clearPending,
  completeErrorMessage,
  connectErrorMessage,
  type FlowMessage,
  loadPending,
  NO_PENDING,
  outcomeNotice,
  POPUP_CLOSED,
  readPopupMessage,
  savePending,
  takeConnectionReturn,
} from "../lib/calendarConnect";
import { useApi } from "./context";

export type CalendarPhase = "idle" | "opening" | "waiting" | "completing";

interface CalendarApi {
  phase: CalendarPhase;
  message: FlowMessage | null;
  /** Sube cuando algo cambió y la lista de conexiones conviene recargarla. */
  version: number;
  start: (provider: string, from: string) => Promise<void>;
  dismiss: () => void;
}

const CalendarContext = createContext<CalendarApi | null>(null);

export function useCalendar(): CalendarApi {
  const value = useContext(CalendarContext);
  if (!value) throw new Error("Falta CalendarProvider");
  return value;
}

type Provider = "google-calendar";

/** Solo se abre Google (o, en el simulador, la propia app): nunca otra URL. */
function safeUrl(raw: string): URL | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" && url.origin !== window.location.origin)
      return null;
    return url.hostname === "accounts.google.com" ||
      url.origin === window.location.origin
      ? url
      : null;
  } catch {
    return null;
  }
}

export function CalendarProvider({ children }: { children: ReactNode }) {
  const api = useApi();
  const navigate = useNavigate();
  const { state } = useAuth();
  const cookieMode = state.status === "operator" && state.mode === "cookie";
  const [phase, setPhase] = useState<CalendarPhase>("idle");
  const [message, setMessage] = useState<FlowMessage | null>(null);
  const [version, setVersion] = useState(0);
  const popup = useRef<Window | null>(null);
  const watcher = useRef<ReturnType<typeof setInterval> | null>(null);
  const phaseRef = useRef<CalendarPhase>("idle");
  const handled = useRef(false);

  const setPhaseBoth = useCallback((next: CalendarPhase) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);

  const stopWatching = useCallback(() => {
    if (watcher.current) clearInterval(watcher.current);
    watcher.current = null;
  }, []);

  const finish = useCallback(
    (result: FlowMessage) => {
      stopWatching();
      setPhaseBoth("idle");
      setMessage(result);
      setVersion((v) => v + 1);
    },
    [setPhaseBoth, stopWatching],
  );

  const complete = useCallback(
    async (ret: ConnectionReturn) => {
      if (ret.outcome !== "autorizado" || !ret.state || !ret.ticket) {
        clearPending();
        return finish(
          outcomeNotice(ret.outcome === "autorizado" ? "vencido" : ret.outcome),
        );
      }
      const pending = loadPending();
      if (!pending || pending.provider !== ret.provider) {
        clearPending();
        return finish(NO_PENDING);
      }
      setPhaseBoth("completing");
      try {
        await unwrap(
          api.POST("/connections/{provider}/complete", {
            params: { path: { provider: ret.provider as Provider } },
            body: {
              state: ret.state,
              ticket: ret.ticket,
              binding: pending.binding,
            },
          }),
        );
        clearPending();
        finish(CONNECTED);
      } catch (cause) {
        clearPending();
        finish(completeErrorMessage(cause));
      }
    },
    [api, finish, setPhaseBoth],
  );

  // Vuelta por redirección de página completa: #conexion=… en la URL.
  useEffect(() => {
    if (handled.current) return;
    handled.current = true;
    const ret = takeConnectionReturn();
    if (!ret) return;
    // El resultado se pinta en la tarjeta de calendario: se vuelve a donde se empezó.
    navigate(loadPending()?.from ?? "/ajustes", { replace: true });
    void complete(ret);
  }, [complete, navigate]);

  // Vuelta por la ventana emergente.
  useEffect(() => {
    function onMessage(event: MessageEvent) {
      const ret = readPopupMessage(event, {
        origin: window.location.origin,
        source: popup.current,
      });
      if (!ret) return;
      stopWatching();
      popup.current = null;
      void complete(ret);
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [complete, stopWatching]);

  useEffect(() => stopWatching, [stopWatching]);

  const start = useCallback(
    async (provider: string, from: string) => {
      if (phaseRef.current !== "idle") return;
      setMessage(null);
      setPhaseBoth("opening");
      // La ventana se abre antes del await para que el navegador no la bloquee.
      const win = window.open(
        "",
        "encorto-conexion",
        "popup=yes,width=520,height=720",
      );
      try {
        const params = { path: { provider: provider as Provider } };
        let target: string;
        if (cookieMode) {
          target = (
            await unwrap(
              // Cookie del panel (en retiro): sin cuerpo. El contrato nuevo
              // ya solo describe bearer, de ahí el `never`.
              api.POST("/connections/{provider}/connect", {
                params,
                body: undefined as never,
              }),
            )
          ).url;
        } else {
          const res = await unwrap(
            api.POST("/connections/{provider}/connect", {
              params,
              body: { return: "web" },
            }),
          );
          if (!res.binding || !res.expiresAt) throw new Error("sin binding");
          savePending({
            provider,
            binding: res.binding,
            expiresAt: res.expiresAt,
            from,
          });
          target = res.url;
        }
        const url = safeUrl(target);
        if (!url) throw new Error("url");
        if (win && !win.closed) {
          popup.current = win;
          win.location.href = url.href;
          setPhaseBoth("waiting");
          stopWatching();
          let ticks = 0;
          watcher.current = setInterval(() => {
            ticks += 1;
            if (!popup.current?.closed) {
              // Sin bearer no hay vuelta que atender: se mira si ya quedó.
              if (cookieMode && ticks % 3 === 0) setVersion((v) => v + 1);
              return;
            }
            popup.current = null;
            if (phaseRef.current === "waiting") finish(POPUP_CLOSED);
          }, 800);
        } else {
          // Sin ventana emergente: se sigue en esta pestaña y la vuelta
          // (#conexion=…) la termina al regresar.
          window.location.assign(url.href);
        }
      } catch (cause) {
        win?.close();
        clearPending();
        finish(
          cause instanceof Error && !("status" in cause)
            ? {
                tone: "error",
                text: "No pudimos abrir Google. Vuelve a intentarlo.",
              }
            : connectErrorMessage(cause),
        );
      }
    },
    [api, cookieMode, finish, setPhaseBoth, stopWatching],
  );

  const value = useMemo<CalendarApi>(
    () => ({
      phase,
      message,
      version,
      start,
      dismiss: () => setMessage(null),
    }),
    [phase, message, version, start],
  );
  return (
    <CalendarContext.Provider value={value}>
      {children}
    </CalendarContext.Provider>
  );
}
