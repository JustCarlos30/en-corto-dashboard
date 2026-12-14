import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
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
});

function cookieRuntime(): { runtime: Runtime; credentials: string[] } {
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
      mock: false,
      cookieCapable: true,
      onAuthLost: () => () => {},
    },
  };
}

describe("entrar en modo cookie", () => {
  it("sin cookie del panel explica Vincular Google y ofrece el código", async () => {
    const { runtime, credentials } = cookieRuntime();
    render(
      <RuntimeContext.Provider value={runtime}>
        <AuthProvider>
          <App />
        </AuthProvider>
      </RuntimeContext.Provider>,
    );
    expect(await screen.findByText(/Vincular Google/)).toBeTruthy();
    const google = screen.getByRole("link", { name: "Entrar con Google" });
    expect(google.getAttribute("href")).toBe("/vincular");
    // El modo bearer sigue disponible.
    expect(screen.getByLabelText("Teléfono (10 dígitos)")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Mandar código" })).toBeTruthy();
    // /me se pidió con la cookie del panel.
    expect(credentials).toContain("include");
  });
});
