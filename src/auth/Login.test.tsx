import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../App";
import { createAuthClient } from "../api/authFetch";
import { createApi } from "../api/client";
import { createMockBackend, type MockBackend } from "../api/mock/server";
import { TokenStore } from "../api/tokens";
import { RuntimeContext } from "../app/context";
import type { Runtime } from "../app/runtime";
import { AuthProvider } from "./AuthProvider";
import { googleCodeFor, MOCK_GOOGLE_OPERATOR } from "./mockGoogle";

let backend: MockBackend | null = null;

afterEach(() => {
  cleanup();
  backend?.stop();
  backend = null;
  sessionStorage.clear();
  window.history.replaceState(null, "", "/");
  vi.unstubAllGlobals();
});

const base = `${window.location.origin}/v1`;

interface Setup {
  runtime: Runtime;
  exchanges: string[];
}

/** Dashboard contra el simulador del contrato; `override` puede contestar antes. */
function setup(
  options: {
    mock?: boolean;
    override?: (req: Request) => Response | undefined;
  } = {},
): Setup {
  backend = createMockBackend({ payEveryMs: 0, replyDelayMs: 0 });
  const real = backend;
  const exchanges: string[] = [];
  const transport = async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input as Request, init);
    if (new URL(req.url).pathname.endsWith("/auth/google/exchange"))
      exchanges.push(await req.clone().text());
    return options.override?.(req) ?? real.fetch(req);
  };
  const tokens = new TokenStore();
  const auth = createAuthClient({
    baseUrl: base,
    tokens,
    credentials: "omit",
    fetch: transport as typeof fetch,
  });
  return {
    exchanges,
    runtime: {
      api: createApi(base, auth.fetch),
      auth,
      tokens,
      base,
      mock: options.mock ?? false,
      cookieCapable: false,
      endCookieSession: async () => {},
      onAuthLost: () => () => {},
    },
  };
}

function renderApp(runtime: Runtime, strict = false) {
  const tree = (
    <RuntimeContext.Provider value={runtime}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </RuntimeContext.Provider>
  );
  render(strict ? <StrictMode>{tree}</StrictMode> : tree);
}

const reply = (status: number, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify({ error: { code: "x", message: "técnico" } }), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });

describe("pantalla de entrar", () => {
  it("tiene una sola acción: Entrar con Google (sin teléfono ni código)", async () => {
    renderApp(
      setup({
        override: (req) =>
          req.url.endsWith("/auth/methods") ? reply(404) : undefined,
      }).runtime,
    );
    expect(
      await screen.findByRole("button", { name: "Entrar con Google" }),
    ).toBeTruthy();
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(screen.queryByRole("textbox")).toBe(null);
    expect(screen.queryByText(/código|Teléfono/)).toBe(null);
    expect(
      screen.getByRole("heading", { name: "Cobra tus consultas con CoDi." }),
    ).toBeTruthy();
    expect(
      screen.getByText("Tú apruebas cada cobro. El banco confirma cada pago."),
    ).toBeTruthy();
    expect(screen.getByText("Tus pacientes solo usan WhatsApp.")).toBeTruthy();
  });

  it("el botón pide POST /login/start con return=app y explica un 429", async () => {
    const calls: [string, RequestInit | undefined][] = [];
    renderApp(setup().runtime);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        calls.push([String(input), init]);
        return new Response("{}", {
          status: 429,
          headers: { "retry-after": "42" },
        });
      }),
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "Entrar con Google" }),
    );
    expect(
      await screen.findByText(
        "Demasiados intentos. Espera 42 segundos y vuelve a intentarlo.",
      ),
    ).toBeTruthy();
    expect(calls).toHaveLength(1);
    expect(calls[0]?.[0]).toBe("/login/start");
    expect(calls[0]?.[1]?.method).toBe("POST");
    expect(JSON.parse(String(calls[0]?.[1]?.body))).toEqual({ return: "app" });
  });
});

describe("botón ocupado", () => {
  it("el mismo botón muestra «Abriendo Google…», sin una caja aparte", async () => {
    renderApp(
      setup({
        override: (req) =>
          req.url.endsWith("/auth/methods") ? reply(404) : undefined,
      }).runtime,
    );
    // POST /login/start que no contesta: el navegador «va» a Google.
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise<Response>(() => {})),
    );
    const button = await screen.findByRole("button", {
      name: "Entrar con Google",
    });
    fireEvent.click(button);
    const busy = await screen.findByRole("button", {
      name: "Abriendo Google…",
    });
    expect(busy).toBe(button);
    expect(busy.getAttribute("aria-busy")).toBe("true");
    expect(busy.getAttribute("aria-disabled")).toBe("true");
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(screen.queryByText(/Te llevamos a Google/)).toBe(null);
    expect(screen.getByRole("status").textContent).toBe("Abriendo Google…");
    // Un segundo clic no vuelve a pedir.
    fireEvent.click(busy);
    expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1);
  });

  it("si falla, el aviso queda junto al botón y se puede reintentar", async () => {
    renderApp(setup().runtime);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("offline");
      }),
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "Entrar con Google" }),
    );
    expect((await screen.findByRole("alert")).textContent).toMatch(
      /No pudimos conectar con Google/,
    );
    const again = screen.getByRole("button", { name: "Entrar con Google" });
    expect(again.getAttribute("aria-busy")).toBe("false");
  });
});

describe("al volver de Google", () => {
  it.each([
    ["no-vinculada", /no tiene acceso a En Corto/],
    ["sin-verificar", /no está verificado/],
    ["vencido", "Se venció el intento. Entra de nuevo."],
    ["error", /Google no completó/],
    ["limite", /Demasiados intentos/],
  ])("#login=%s muestra el mensaje y limpia el hash", async (outcome, text) => {
    window.history.replaceState(null, "", `/app/#login=${outcome}`);
    const { runtime, exchanges } = setup();
    renderApp(runtime);
    expect(await screen.findByText(text)).toBeTruthy();
    expect(window.location.hash).toBe("");
    expect(window.location.pathname).toBe("/app/");
    expect(exchanges).toEqual([]);
  });

  it("canjea el código una sola vez (StrictMode), sin verifier, y entra al día", async () => {
    window.history.replaceState(
      null,
      "",
      `/app/#login=ok&code=${MOCK_GOOGLE_OPERATOR}`,
    );
    const { runtime, exchanges } = setup();
    renderApp(runtime, true);
    expect(
      await screen.findByPlaceholderText("Escribe a tu equipo…"),
    ).toBeTruthy();
    expect(window.location.hash).toBe("");
    expect(exchanges).toHaveLength(1);
    const sent = JSON.parse(exchanges[0] ?? "{}");
    expect(sent.code).toBe(MOCK_GOOGLE_OPERATOR);
    expect(sent.deviceLabel).toMatch(/^Dashboard/);
    expect("verifier" in sent).toBe(false);
    expect(sessionStorage.getItem("encorto.session")).toContain("refreshToken");
  });

  it("una cuenta nueva (scope signup) sigue al alta", async () => {
    window.history.replaceState(
      null,
      "",
      `/app/#login=ok&code=${googleCodeFor("ana-nueva")}`,
    );
    renderApp(setup().runtime, true);
    expect(
      await screen.findByRole("heading", {
        name: "¿Cómo te llamas?",
      }),
    ).toBeTruthy();
  });

  it.each([
    [401, {}, "Se venció el intento. Entra de nuevo."],
    [
      429,
      { "retry-after": "30" },
      "Demasiados intentos. Espera 30 segundos y vuelve a intentarlo.",
    ],
    [501, {}, /no está disponible en este servidor/],
    [400, {}, "Se venció el intento. Entra de nuevo."],
    [500, {}, /Algo falló de nuestro lado/],
  ])(
    "si el canje responde %s muestra un mensaje claro",
    async (status, headers, text) => {
      window.history.replaceState(
        null,
        "",
        `/app/#login=ok&code=${googleCodeFor("x")}`,
      );
      renderApp(
        setup({
          override: (req) =>
            req.url.endsWith("/auth/google/exchange")
              ? reply(status, headers)
              : undefined,
        }).runtime,
      );
      expect(await screen.findByText(text)).toBeTruthy();
      expect(
        screen.getByRole("button", { name: "Entrar con Google" }),
      ).toBeTruthy();
      expect(screen.queryByText("técnico")).toBe(null);
    },
  );

  it("sin red al canjear avisa y deja volver a intentar", async () => {
    window.history.replaceState(
      null,
      "",
      `/app/#login=ok&code=${googleCodeFor("x")}`,
    );
    renderApp(
      setup({
        override: (req) => {
          if (req.url.endsWith("/auth/google/exchange"))
            throw new TypeError("offline");
          return undefined;
        },
      }).runtime,
    );
    expect(await screen.findByText(/Revisa tu internet/)).toBeTruthy();
  });
});

describe("en el simulador", () => {
  it("el botón entra directo a la cuenta de demo, sin salir a Google", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    renderApp(setup({ mock: true }).runtime);
    fireEvent.click(
      await screen.findByRole("button", { name: "Entrar con Google" }),
    );
    expect(
      await screen.findByPlaceholderText("Escribe a tu equipo…"),
    ).toBeTruthy();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("«cuenta nueva» recorre el camino del alta", async () => {
    renderApp(setup({ mock: true }).runtime);
    fireEvent.click(
      await screen.findByRole("button", {
        name: "Simulador: probar como cuenta nueva",
      }),
    );
    expect(
      await screen.findByRole("heading", {
        name: "¿Cómo te llamas?",
      }),
    ).toBeTruthy();
  });
});
