// Piezas de larga vida: tokens, fetch con sesión, cliente tipado y, en modo
// simulador, el backend falso. Se arma una vez antes de pintar la app.
import {
  type AuthClient,
  type AuthLostReason,
  createAuthClient,
} from "../api/authFetch";
import { type Api, createApi } from "../api/client";
import { API_MOCK, apiBase, apiOrigin, sameOriginApi } from "../api/config";
import { createCookieLogout } from "../api/cookieSession";
import { TokenStore } from "../api/tokens";

export interface Runtime {
  api: Api;
  auth: AuthClient;
  tokens: TokenStore;
  base: string;
  mock: boolean;
  /** Se puede intentar la cookie del panel (dashboard en el origen del api). */
  cookieCapable: boolean;
  /** Termina la sesión del panel (cookie) en el servidor, que es quien la borra. */
  endCookieSession: () => Promise<void>;
  onAuthLost: (listener: (reason: AuthLostReason) => void) => () => void;
}

export async function createRuntime(): Promise<Runtime> {
  const base = apiBase();
  const tokens = new TokenStore();
  const listeners = new Set<(reason: AuthLostReason) => void>();
  let transport: typeof fetch | undefined;
  if (API_MOCK) {
    const { createMockBackend } = await import("../api/mock/server");
    transport = createMockBackend().fetch as typeof fetch;
  }
  const cookieCapable = sameOriginApi();
  const auth = createAuthClient({
    baseUrl: base,
    tokens,
    credentials: cookieCapable ? "include" : "omit",
    fetch: transport,
    onAuthLost: (reason) => {
      for (const listener of listeners) listener(reason);
    },
  });
  return {
    api: createApi(base, auth.fetch),
    auth,
    tokens,
    base,
    mock: API_MOCK,
    cookieCapable,
    endCookieSession: createCookieLogout(apiOrigin(), transport),
    onAuthLost: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
