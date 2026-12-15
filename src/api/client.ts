// Cliente tipado del contrato (openapi-fetch) y forma única de los errores.
import createClient from "openapi-fetch";
import type { ApiPaths, ErrorCode } from "./types";

export type FetchLike = (input: Request) => Promise<Response>;

export function createApi(baseUrl: string, fetch: FetchLike) {
  return createClient<ApiPaths>({ baseUrl, fetch });
}

export type Api = ReturnType<typeof createApi>;

export class ApiError extends Error {
  constructor(
    readonly code: ErrorCode | "network",
    message: string,
    readonly status: number,
    readonly retryAfter?: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

const FALLBACK: Partial<Record<number, string>> = {
  401: "Tu sesión terminó. Vuelve a entrar.",
  403: "No tienes permiso para esto.",
  404: "No lo encontré.",
  409: "Ya cambió mientras lo veías. Recarga y vuelve a intentar.",
  429: "Demasiados intentos. Espera un momento.",
};

function toError(error: unknown, response: Response): ApiError {
  const body = error as
    | { error?: { code?: ErrorCode; message?: string } }
    | undefined;
  const retry = Number(response.headers.get("retry-after"));
  return new ApiError(
    body?.error?.code ?? "unavailable",
    body?.error?.message ??
      FALLBACK[response.status] ??
      "Algo falló de nuestro lado. Intenta de nuevo en un momento.",
    response.status,
    Number.isFinite(retry) && retry > 0 ? retry : undefined,
  );
}

type Result = { data?: unknown; error?: unknown; response: Response };

/** Devuelve `data` o lanza ApiError con el `message` apto para mostrar. */
export async function unwrap<R extends Result>(
  promise: Promise<R>,
): Promise<NonNullable<R["data"]>> {
  return (await unwrapWithStatus(promise)).data;
}

/** Como `unwrap`, pero conserva el código (202 = en cola en el worker). */
export async function unwrapWithStatus<R extends Result>(
  promise: Promise<R>,
): Promise<{ data: NonNullable<R["data"]>; status: number }> {
  let result: R;
  try {
    result = await promise;
  } catch (cause) {
    if (cause instanceof DOMException && cause.name === "AbortError")
      throw cause;
    throw new ApiError(
      "network",
      "Sin conexión con En Corto. Revisa tu internet.",
      0,
    );
  }
  if (result.error !== undefined || !result.response.ok) {
    throw toError(result.error, result.response);
  }
  return {
    data: result.data as NonNullable<R["data"]>,
    status: result.response.status,
  };
}

/** 503 `unavailable`: el servidor no abrió sus datos; es pasajero (Retry-After). */
export function isUnavailable(error: unknown): error is ApiError {
  return (
    error instanceof ApiError &&
    error.status === 503 &&
    error.code === "unavailable"
  );
}

export const UNAVAILABLE_TEXT =
  "No disponible por ahora. No es algo que hiciste: suele resolverse en un minuto.";

export function errorMessage(error: unknown): string {
  if (isUnavailable(error)) return UNAVAILABLE_TEXT;
  if (error instanceof ApiError) return error.message;
  return "Algo falló. Intenta de nuevo.";
}
