// fetch con sesión. Lo usan openapi-fetch y el cliente SSE.
//
// Modo bearer: pone `Authorization`, refresca antes de que venza el access y,
// si llega un 401, refresca una sola vez (una sola petición de refresh aunque
// fallen varias a la vez) y reintenta. Si el refresh responde 401 (vencido,
// revocado o reutilizado: el backend revoca la familia), limpia y avisa para
// volver a entrar.
//
// Modo cookie: sin tokens; manda la cookie del panel si el api es del mismo
// origen. Un 401 también avisa.
import type { TokenStore } from "./tokens";
import type { TokenPair } from "./types";

export type AuthLostReason = "expired" | "logout";

export interface AuthClientOptions {
  baseUrl: string;
  tokens: TokenStore;
  credentials?: RequestCredentials;
  fetch?: typeof fetch;
  now?: () => number;
  /** Refrescar si al access le queda menos que esto. */
  refreshSkewMs?: number;
  onAuthLost?: (reason: AuthLostReason) => void;
  onTokens?: (pair: TokenPair) => void;
}

export interface AuthClient {
  fetch: (input: Request | string, init?: RequestInit) => Promise<Response>;
  /** true = par nuevo; false = sesión perdida. Lanza si no hubo red. */
  refresh: () => Promise<boolean>;
}

const PUBLIC_PATHS = ["/auth/otp", "/auth/otp/verify", "/auth/refresh"];

export function createAuthClient(options: AuthClientOptions): AuthClient {
  const {
    baseUrl,
    tokens,
    credentials = "omit",
    now = Date.now,
    refreshSkewMs = 30_000,
  } = options;
  const doFetch = options.fetch ?? ((...args) => globalThis.fetch(...args));
  let inflight: Promise<boolean> | null = null;

  function lost(): void {
    tokens.clear();
    options.onAuthLost?.("expired");
  }

  async function runRefresh(): Promise<boolean> {
    const refreshToken = tokens.refresh;
    if (!refreshToken) return false;
    const res = await doFetch(`${baseUrl}/auth/refresh`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ refreshToken }),
      credentials: "omit",
    });
    if (res.ok) {
      const pair = (await res.json()) as TokenPair;
      tokens.set(pair);
      options.onTokens?.(pair);
      return true;
    }
    if (res.status === 401) {
      lost();
      return false;
    }
    // 429 o 5xx: la sesión sigue; que reintente quien llamó.
    throw new Error(`refresh ${res.status}`);
  }

  function refresh(): Promise<boolean> {
    if (!inflight) {
      inflight = runRefresh().finally(() => {
        inflight = null;
      });
    }
    return inflight;
  }

  function withAuth(req: Request): Request {
    const headers = new Headers(req.headers);
    const access = tokens.access;
    if (access) headers.set("authorization", `Bearer ${access}`);
    return new Request(req, {
      headers,
      credentials: access ? "omit" : credentials,
    });
  }

  async function authFetch(
    input: Request | string,
    init?: RequestInit,
  ): Promise<Response> {
    const original = new Request(input, init);
    const path = new URL(original.url).pathname;
    if (PUBLIC_PATHS.some((p) => path.endsWith(p))) {
      return doFetch(new Request(original, { credentials: "omit" }));
    }

    const bearer = tokens.hasSession();
    if (
      bearer &&
      (!tokens.access || tokens.accessExpiry - now() < refreshSkewMs)
    ) {
      const ok = await refresh();
      if (!ok) return unauthorized();
    }

    const retry = original.clone();
    const res = await doFetch(withAuth(original));
    if (res.status !== 401) return res;

    if (!tokens.hasSession()) {
      // Modo cookie (o ya sin sesión): no hay nada que refrescar.
      if (!bearer) options.onAuthLost?.("expired");
      return res;
    }
    const ok = await refresh();
    if (!ok) return res;
    const second = await doFetch(withAuth(retry));
    if (second.status === 401) lost();
    return second;
  }

  return { fetch: authFetch, refresh };
}

function unauthorized(): Response {
  return new Response(
    JSON.stringify({
      error: {
        code: "unauthorized",
        message: "Tu sesión terminó. Vuelve a entrar.",
      },
    }),
    { status: 401, headers: { "content-type": "application/json" } },
  );
}
