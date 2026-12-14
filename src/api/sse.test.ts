import { describe, expect, it, vi } from "vitest";
import {
  backoffDelay,
  createSseParser,
  openEventStream,
  type SseMessage,
} from "./sse";
import type { AppEvent } from "./types";

function streamOf(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const c of chunks) controller.enqueue(encoder.encode(c));
      controller.close();
    },
  });
}

function sseResponse(chunks: string[]): Response {
  return new Response(streamOf(chunks), {
    status: 200,
    headers: { "content-type": "text/event-stream" },
  });
}

const event = (id: number, type: AppEvent["type"] = "charge.updated") =>
  `id: ${id}\nevent: ${type}\ndata: ${JSON.stringify({ id: String(id), type, at: "2026-12-14T10:00:00Z", data: { chargeId: `c${id}`, status: "verified" } })}\n\n`;

describe("parser SSE", () => {
  it("arma eventos aunque lleguen partidos y omite comentarios", () => {
    const seen: SseMessage[] = [];
    const parser = createSseParser((m) => seen.push(m));
    parser.feed(": ping\n\nid: 7\nevent: pl");
    parser.feed('an.created\ndata: {"a":\ndata: 1}\r\n\r\n');
    parser.feed("event: reset\ndata: {}\n\n");
    expect(seen).toEqual([
      { id: "7", event: "plan.created", data: '{"a":\n1}', retry: undefined },
      { id: undefined, event: "reset", data: "{}", retry: undefined },
    ]);
  });
});

describe("flujo de eventos", () => {
  it("reconecta al cortarse y reanuda con Last-Event-ID", async () => {
    const headers: Array<string | null> = [];
    let call = 0;
    const events: string[] = [];
    let stop = () => {};
    const fetch = vi.fn(async (_url: Request | string, init?: RequestInit) => {
      headers.push(new Headers(init?.headers).get("last-event-id"));
      call += 1;
      if (call === 1) return sseResponse([event(1), event(2)]);
      if (call === 2) return sseResponse([event(3)]);
      stop();
      return new Response(null, { status: 503 });
    });
    const stream = openEventStream({
      url: "https://api.test/v1/events",
      fetch,
      onEvent: (e) => events.push(e.id),
      onReset: () => {},
      sleep: async () => {},
    });
    stop = stream.close;
    await stream.done;
    expect(events).toEqual(["1", "2", "3"]);
    expect(headers).toEqual([null, "2", "3"]);
    expect(stream.lastEventId()).toBe("3");
  });

  it("espera cada vez más tras fallos seguidos y vuelve a empezar al conectar", async () => {
    const delays: number[] = [];
    let call = 0;
    let stop = () => {};
    const fetch = vi.fn(async () => {
      call += 1;
      if (call <= 3) throw new TypeError("sin red");
      if (call === 4) return sseResponse([event(1)]);
      if (call === 5) return new Response(null, { status: 502 });
      stop();
      return new Response(null, { status: 502 });
    });
    const stream = openEventStream({
      url: "https://api.test/v1/events",
      fetch,
      onEvent: () => {},
      onReset: () => {},
      minDelayMs: 1000,
      maxDelayMs: 30_000,
      random: () => 1,
      sleep: async (ms) => {
        delays.push(ms);
      },
    });
    stop = stream.close;
    await stream.done;
    // 3 fallos: 1 s, 2 s, 4 s; corte normal: 1 s; fallo nuevo: de nuevo 1 s.
    expect(delays.slice(0, 5)).toEqual([1000, 2000, 4000, 1000, 1000]);
  });

  it("con `reset` olvida el cursor y pide recargar por REST", async () => {
    const headers: Array<string | null> = [];
    const onReset = vi.fn();
    let call = 0;
    let stop = () => {};
    const fetch = vi.fn(async (_url: Request | string, init?: RequestInit) => {
      headers.push(new Headers(init?.headers).get("last-event-id"));
      call += 1;
      if (call === 1)
        return sseResponse(["event: reset\ndata: {}\n\n", event(50)]);
      stop();
      return sseResponse([]);
    });
    const stream = openEventStream({
      url: "https://api.test/v1/events",
      fetch,
      lastEventId: "3",
      onEvent: () => {},
      onReset,
      sleep: async () => {},
    });
    stop = stream.close;
    await stream.done;
    expect(onReset).toHaveBeenCalledOnce();
    expect(headers).toEqual(["3", "50"]);
  });

  it("se detiene si la sesión ya no sirve (401 tras el refresh)", async () => {
    const onUnauthorized = vi.fn();
    const fetch = vi.fn(async () => new Response(null, { status: 401 }));
    const stream = openEventStream({
      url: "https://api.test/v1/events",
      fetch,
      onEvent: () => {},
      onReset: () => {},
      onUnauthorized,
      sleep: async () => {},
    });
    await stream.done;
    expect(fetch).toHaveBeenCalledOnce();
    expect(onUnauthorized).toHaveBeenCalledOnce();
  });

  it("la espera tiene tope", () => {
    expect(backoffDelay(10, 1000, 30_000, () => 1)).toBe(30_000);
    expect(backoffDelay(0, 1000, 30_000, () => 0)).toBe(500);
  });
});
