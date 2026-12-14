// Esperar a que el worker termine lo que el api dejó en cola (cancelar con
// 202, un plan aprobado que sigue `pending`). El cambio llega por /events; el
// sondeo cubre un flujo caído.

export interface PollOptions {
  intervalMs?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
}

function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const t = setTimeout(done, ms);
    function done() {
      clearTimeout(t);
      signal?.removeEventListener("abort", done);
      resolve();
    }
    signal?.addEventListener("abort", done);
  });
}

/**
 * Llama a `load` cada `intervalMs` hasta que `settled(valor)` sea verdadero,
 * venza o se aborte. Los errores de red se reintentan.
 */
export async function pollUntil<T>(
  load: () => Promise<T>,
  settled: (value: T) => boolean,
  opts: PollOptions = {},
): Promise<{ value: T | null; settled: boolean }> {
  const interval = opts.intervalMs ?? 2000;
  const timeout = opts.timeoutMs ?? 30_000;
  const sleep = opts.sleep ?? defaultSleep;
  let last: T | null = null;
  let waited = 0;
  while (!opts.signal?.aborted) {
    await sleep(interval, opts.signal);
    waited += interval;
    if (opts.signal?.aborted) break;
    try {
      last = await load();
      if (settled(last)) return { value: last, settled: true };
    } catch {
      // Sin red: otra vuelta.
    }
    if (waited >= timeout) break;
  }
  return { value: last, settled: false };
}

/** Estados en los que un cobro ya no cambia por una cancelación en cola. */
export function chargeClosed(status: string): boolean {
  return ["verified", "expired", "cancelled", "rejected"].includes(status);
}
