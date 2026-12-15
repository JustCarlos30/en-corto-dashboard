import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../App";
import { createAuthClient } from "../api/authFetch";
import { createApi } from "../api/client";
import { TokenStore } from "../api/tokens";
import { RuntimeContext } from "../app/context";
import type { Runtime } from "../app/runtime";
import { AuthProvider } from "./AuthProvider";

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  window.history.replaceState(null, "", "/");
  vi.unstubAllGlobals();
});

function cookieRuntime(mock = false): {
  runtime: Runtime;
  credentials: string[];
} {
  const credentials: string[] = [];
  const base = `${window.location.origin}/v1`;
  const tokens = new TokenStore();
  const auth = createAuthClient({
    baseUrl: base,
    tokens,
    credentials: "include",
    fetch: async (input) => {
      const req = input as Request;
      credentials.push(req.credentials);
      return new Response(
        JSON.stringify({
          error: { code: "unauthorized", message: "Sin sesión." },
        }),
        { status: 401, headers: { "content-type": "application/json" } },
      );
    },
  });
  return {
    credentials,
    runtime: {
      api: createApi(base, auth.fetch),
      auth,
      tokens,
      base,
      mock,
      cookieCapable: !mock,
      endCookieSession: async () => {},
      onAuthLost: () => () => {},
    },
  };
}

describe("entrar en modo cookie", () => {
  it("sin cookie del panel pone el código primero y Google solo para quien ya vinculó", async () => {
    const { runtime, credentials } = cookieRuntime();
    render(
      <RuntimeContext.Provider value={runtime}>
        <AuthProvider>
          <App />
        </AuthProvider>
      </RuntimeContext.Provider>,
    );
    expect(
      await screen.findByRole("heading", { name: "Entra con tu número" }),
    ).toBeTruthy();
    // Nada de mandar a escribir «Vincular Google» a un bot.
    expect(screen.queryByText(/Vincular Google/)).toBe(null);
    expect(
      screen.getByText(
        /Solo funciona con una cuenta de Google que ya vinculaste/,
      ),
    ).toBeTruthy();
    // Ya no manda a /vincular (solo sirve para la primera vinculación).
    expect(screen.queryByRole("link", { name: "Entrar con Google" })).toBe(
      null,
    );
    expect(
      screen.getByRole("button", { name: "Entrar con Google" }),
    ).toBeTruthy();
    // El modo bearer sigue disponible.
    expect(screen.getByLabelText("Teléfono (10 dígitos)")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Mandarme el código" }),
    ).toBeTruthy();
    // /me se pidió con la cookie del panel.
    expect(credentials).toContain("include");
  });
});

function renderApp(runtime: Runtime) {
  render(
    <RuntimeContext.Provider value={runtime}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </RuntimeContext.Provider>,
  );
}

describe("Entrar con Google desde /app/", () => {
  it("el botón pide POST /login/start con return=app y explica un 429", async () => {
    const calls: [string, RequestInit | undefined][] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        calls.push([String(input), init]);
        return new Response(JSON.stringify({ error: "Request rejected" }), {
          status: 429,
          headers: { "retry-after": "42" },
        });
      }),
    );
    const { runtime } = cookieRuntime();
    renderApp(runtime);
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

  it.each([
    ["sin-vincular", "", /no está vinculada a ninguna cuenta de En Corto/],
    ["revisa-whatsapp", "&codigo=0427", /código del mensaje es 0427/],
    ["vencido", "", /El intento venció/],
    ["limite", "", /Demasiados intentos/],
  ])(
    "al volver con #login=%s muestra el mensaje y limpia el hash",
    async (outcome, extra, text) => {
      window.history.replaceState(null, "", `/app/#login=${outcome}${extra}`);
      const { runtime } = cookieRuntime();
      renderApp(runtime);
      expect(await screen.findByText(text)).toBeTruthy();
      expect(window.location.hash).toBe("");
      expect(window.location.pathname).toBe("/app/");
    },
  );

  it("en el simulador no usa la red", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const { runtime } = cookieRuntime(true);
    renderApp(runtime);
    const button = await screen.findByRole("button", {
      name: "Entrar con Google",
    });
    const before = fetchSpy.mock.calls.length;
    fireEvent.click(button);
    expect(
      await screen.findByText(/Simulador: no salimos a Google/),
    ).toBeTruthy();
    expect(fetchSpy.mock.calls.length).toBe(before);
  });
});
