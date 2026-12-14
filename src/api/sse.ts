// Cliente SSE sobre fetch: EventSource no deja mandar cabeceras y el bearer va
// en `Authorization`, nunca en la URL (D4). Reanuda con Last-Event-ID,
// reconecta con espera exponencial y atiende `event: reset` (el cursor venció:
// la app recarga todo por REST y sigue con eventos nuevos).
import type { AppEvent } from "./types";

export interface SseMessage {
  id?: string;
  event: string;
  data: string;
  retry?: number;
}

/** Parser incremental de text/event-stream (WHATWG). */
export function createSseParser(onMessage: (message: SseMessage) => void) {
  let buffer = "";
  let data: string[] = [];
  let event = "";
  let id: string | undefined;
  let retry: number | undefined;

  function dispatch(): void {
    if (data.length === 0 && !event) {
      id = undefined;
      retry = undefined;
      return;
    }
    onMessage({ id, event: event || "message", data: data.join("\n"), retry });
    data = [];
    event = "";
    id = undefined;
    retry = undefined;
  }

  function line(text: string): void {
    if (text === "") {
      dispatch();
      return;
    }
    if (text.startsWith(":")) return; // comentario («: ping»)
    const colon = text.indexOf(":");
    const field = colon === -1 ? text : text.slice(0, colon);
    let value = colon === -1 ? "" : text.slice(colon + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    if (field === "data") data.push(value);
    else if (field === "event") event = value;
    else if (field === "id" && !value.includes("\0")) id = value;
    else if (field === "retry" && /^\d+$/.test(value)) retry = Number(value);
  }

  return {
    feed(chunk: string): void {
      buffer += chunk;
      let index = buffer.search(/\r\n|\r|\n/);
      while (index !== -1) {
        const sep =
          buffer[index] === "\r" && buffer[index + 1] === "\n" ? 2 : 1;
        line(buffer.slice(0, index));
        buffer = buffer.slice(index + sep);
        index = buffer.search(/\r\n|\r|\n/);
      }
    },
  };
}

export type StreamStatus = "connecting" | "open" | "retrying" | "stopped";

export interface EventStreamOptions {
  url: string;
  fetch: (input: Request | string, init?: RequestInit) => Promise<Response>;
  onEvent: (event: AppEvent) => void;
  onReset: () => void;
  onStatus?: (status: StreamStatus) => void;
  /** 401 después del refresh: la sesión ya no sirve. */
  onUnauthorized?: () => void;
  lastEventId?: string;
  minDelayMs?: number;
  maxDelayMs?: number;
  random?: () => number;
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
}

export interface EventStream {
  close: () => void;
  lastEventId: () => string | undefined;
  done: Promise<void>;
}

function defaultSleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });
}

export function backoffDelay(
  attempt: number,
  min: number,
  max: number,
  random: () => number,
): number {
  const ceiling = Math.min(max, min * 2 ** attempt);
  // «Full jitter» acotado: entre la mitad y el tope.
  return Math.round(ceiling / 2 + random() * (ceiling / 2));
}

export function openEventStream(options: EventStreamOptions): EventStream {
  const controller = new AbortController();
  const { signal } = controller;
  const min = options.minDelayMs ?? 1000;
  const max = options.maxDelayMs ?? 30_000;
  const random = options.random ?? Math.random;
  const sleep = options.sleep ?? defaultSleep;
  let lastId = options.lastEventId;
  let serverRetry: number | undefined;
  let opened = false;

  function handle(message: SseMessage): void {
    if (message.retry !== undefined) serverRetry = message.retry;
    if (message.event === "reset") {
      lastId = undefined;
      options.onReset();
      return;
    }
    if (message.id !== undefined) lastId = message.id;
    if (message.event === "message" && !message.data) return;
    try {
      const parsed = JSON.parse(message.data) as AppEvent;
      options.onEvent({
        ...parsed,
        id: parsed.id ?? message.id ?? "",
        type: parsed.type ?? message.event,
      });
    } catch {
      // Un evento ilegible no tumba el flujo.
    }
  }

  async function connectOnce(): Promise<"ended" | "failed" | "unauthorized"> {
    const headers: Record<string, string> = { accept: "text/event-stream" };
    if (lastId) headers["last-event-id"] = lastId;
    let res: Response;
    try {
      res = await options.fetch(options.url, {
        headers,
        signal,
        cache: "no-store",
      });
    } catch {
      return "failed";
    }
    if (res.status === 401 || res.status === 403) return "unauthorized";
    if (!res.ok || !res.body) return "failed";
    opened = true;
    options.onStatus?.("open");
    const parser = createSseParser(handle);
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        parser.feed(value);
      }
    } catch {
      return signal.aborted ? "ended" : "failed";
    }
    return "ended";
  }

  async function loop(): Promise<void> {
    let attempt = 0;
    while (!signal.aborted) {
      options.onStatus?.(attempt === 0 ? "connecting" : "retrying");
      opened = false;
      const outcome = await connectOnce();
      if (signal.aborted) break;
      if (outcome === "unauthorized") {
        options.onUnauthorized?.();
        break;
      }
      if (outcome === "ended") {
        // Corte normal (10 min del servidor): reconecta pronto con el cursor.
        attempt = 0;
        options.onStatus?.("retrying");
        await sleep(serverRetry ?? min, signal);
        continue;
      }
      // Si alcanzó a abrir, el problema fue pasajero: empieza la espera de cero.
      if (opened) attempt = 0;
      await sleep(
        backoffDelay(attempt, serverRetry ?? min, max, random),
        signal,
      );
      attempt += 1;
    }
    // Tras close() no se avisa: otro flujo (p. ej. el remontaje de StrictMode)
    // ya puede estar reportando su propio estado.
    if (!signal.aborted) options.onStatus?.("stopped");
  }

  const done = loop();
  return {
    close: () => controller.abort(),
    lastEventId: () => lastId,
    done,
  };
}
