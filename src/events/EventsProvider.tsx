// Un solo flujo SSE por sesión. Las vistas se suscriben por tipo; `reset`
// (cursor vencido) les pide recargar todo por REST.
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { openEventStream, type StreamStatus } from "../api/sse";
import type { AppEvent, AppEventType } from "../api/types";
import { useRuntime } from "../app/context";
import { useToast } from "../app/toasts";
import { formatMoney } from "../lib/format";

/** `reset` = recarga todo; `local.plans` = la propia app cambió planes. */
export type LiveSignal = AppEvent | { type: "reset" } | { type: "local.plans" };
type Listener = (signal: LiveSignal) => void;

interface EventsApi {
  status: StreamStatus;
  subscribe: (listener: Listener) => () => void;
  emit: (signal: LiveSignal) => void;
}

const EventsContext = createContext<EventsApi | null>(null);
const CURSOR_KEY = "encorto.lastEventId";

function readCursor(): string | undefined {
  try {
    return sessionStorage.getItem(CURSOR_KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

function saveCursor(id: string | undefined): void {
  try {
    if (id) sessionStorage.setItem(CURSOR_KEY, id);
    else sessionStorage.removeItem(CURSOR_KEY);
  } catch {
    // sin almacenamiento
  }
}

export function EventsProvider({ children }: { children: ReactNode }) {
  const { auth, base } = useRuntime();
  const toast = useToast();
  const [status, setStatus] = useState<StreamStatus>("connecting");
  const listeners = useRef(new Set<Listener>());

  const api = useMemo<EventsApi>(
    () => ({
      status: "connecting",
      subscribe(listener) {
        listeners.current.add(listener);
        return () => listeners.current.delete(listener);
      },
      emit(signal) {
        for (const listener of listeners.current) listener(signal);
      },
    }),
    [],
  );

  useEffect(() => {
    const stream = openEventStream({
      url: `${base}/events`,
      fetch: auth.fetch,
      lastEventId: readCursor(),
      onStatus: setStatus,
      onReset: () => {
        saveCursor(undefined);
        api.emit({ type: "reset" });
      },
      onEvent: (event) => {
        saveCursor(event.id);
        if (event.type === "payment.verified" && "verifiedAt" in event.data) {
          toast(
            `¡Ya cayó! ${event.data.alias} pagó ${formatMoney(event.data.amountMinor)}.`,
            "ok",
          );
        } else if (event.type === "plan.created") {
          toast("Hay un plan nuevo para aprobar.", "info");
        }
        api.emit(event);
      },
    });
    return () => stream.close();
  }, [auth, base, api, toast]);

  const value = useMemo(() => ({ ...api, status }), [api, status]);
  return (
    <EventsContext.Provider value={value}>{children}</EventsContext.Provider>
  );
}

export function useEvents(): EventsApi {
  const value = useContext(EventsContext);
  if (!value) throw new Error("Falta EventsProvider");
  return value;
}

/** Llama a `onChange` cuando llega un evento de esos tipos o un reset. */
export function useLive(
  types: Array<AppEventType | "local.plans">,
  onChange: (signal: LiveSignal) => void,
): void {
  const { subscribe } = useEvents();
  const ref = useRef(onChange);
  ref.current = onChange;
  const key = types.join(",");
  useEffect(
    () =>
      subscribe((signal) => {
        if (signal.type === "reset" || key.split(",").includes(signal.type))
          ref.current(signal);
      }),
    [subscribe, key],
  );
}
