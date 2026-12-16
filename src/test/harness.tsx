// Monta la app completa contra el simulador, con una sesión ya abierta, para
// probar pantallas con el flujo real (rutas, eventos, planes) sin pasar por el
// login. `intercept` deja ver o contestar peticiones antes del simulador.
import { render } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import { App, routerBasename } from "../App";
import { createAuthClient } from "../api/authFetch";
import { createApi } from "../api/client";
import { DEMO_PHONE, googleCodeForPhone } from "../api/mock/seed";
import { createMockBackend, type MockBackend } from "../api/mock/server";
import { TokenStore } from "../api/tokens";
import type { Me, TokenPair } from "../api/types";
import { RuntimeContext } from "../app/context";
import type { Runtime } from "../app/runtime";
import { AuthProvider } from "../auth/AuthProvider";

const TEST_BASE = "https://api.test/v1";

interface SeenRequest {
  method: string;
  path: string;
  query: URLSearchParams;
}

export interface MountOptions {
  /** Cuenta con la que entra (teléfono de demo; otro valor abre el alta). */
  phone?: string;
  /** Ruta dentro del dashboard, p. ej. «/nuevo?tipo=recordar». */
  path?: string;
  /** false = como el dashboard real (no el simulador del navegador). */
  mock?: boolean;
  cookieCapable?: boolean;
  /**
   * «cookie»: no hay tokens; el transporte hace de cookie del panel y pone la
   * sesión por su cuenta (el navegador la mandaría solo).
   */
  session?: "bearer" | "cookie";
  /** Opciones del simulador (p. ej. `calendarOutcome`, `bankMs`). */
  backendOptions?: Parameters<typeof createMockBackend>[0];
  /** Contesta una petición en lugar del simulador (devuelve undefined = pasa). */
  intercept?: (
    req: Request,
  ) => Response | undefined | Promise<Response | undefined>;
  /** Cambia lo que contesta GET /me (p. ej. otro estado de la CLABE). */
  me?: (me: Me) => Me;
}

const active: MockBackend[] = [];

export async function mountApp(options: MountOptions = {}) {
  const backend: MockBackend = createMockBackend({
    payEveryMs: 0,
    replyDelayMs: 0,
    ...options.backendOptions,
  });
  active.push(backend);
  const seen: SeenRequest[] = [];
  const transport = async (
    input: RequestInfo | URL,
    init?: RequestInit,
  ): Promise<Response> => {
    let req = new Request(input as Request, init);
    if (options.session === "cookie" && !req.headers.has("authorization")) {
      const headers = new Headers(req.headers);
      headers.set("authorization", `Bearer ${pair.accessToken}`);
      req = new Request(req, { headers });
    }
    const url = new URL(req.url);
    seen.push({
      method: req.method,
      path: url.pathname,
      query: url.searchParams,
    });
    const answer = await options.intercept?.(req.clone());
    if (answer) return answer;
    const res = await backend.fetch(req);
    if (
      options.me &&
      req.method === "GET" &&
      url.pathname === "/v1/me" &&
      res.ok
    )
      return Response.json(options.me((await res.json()) as Me));
    return res;
  };

  const phone = options.phone ?? DEMO_PHONE;
  const login = await backend.fetch(`${TEST_BASE}/auth/google/exchange`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ code: googleCodeForPhone(phone) }),
  });
  const pair = (await login.json()) as TokenPair;

  const tokens = new TokenStore();
  if (options.session !== "cookie") tokens.set(pair);
  const auth = createAuthClient({
    baseUrl: TEST_BASE,
    tokens,
    credentials: "omit",
    fetch: transport as typeof fetch,
  });
  const endCookieSession = vi.fn(async () => {});
  const runtime: Runtime = {
    api: createApi(TEST_BASE, auth.fetch),
    auth,
    tokens,
    base: TEST_BASE,
    mock: options.mock ?? true,
    cookieCapable: options.cookieCapable ?? options.session === "cookie",
    endCookieSession,
    onAuthLost: () => () => {},
  };

  const prefix = routerBasename(import.meta.env.BASE_URL);
  window.history.pushState({}, "", `${prefix}${options.path ?? "/"}`);
  render(
    <RuntimeContext.Provider value={runtime}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </RuntimeContext.Provider>,
  );
  return { backend, runtime, seen, endCookieSession, user: userEvent.setup() };
}

export function resetApp() {
  for (const backend of active.splice(0)) backend.stop();
  sessionStorage.clear();
  localStorage.clear();
  window.history.replaceState(null, "", "/");
}
