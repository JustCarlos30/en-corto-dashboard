import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createAuthClient } from "../api/authFetch";
import { createApi } from "../api/client";
import { createCookieLogout } from "../api/cookieSession";
import { TokenStore } from "../api/tokens";
import type { Me } from "../api/types";
import { RuntimeContext } from "../app/context";
import type { Runtime } from "../app/runtime";
import { AuthProvider, useAuth } from "./AuthProvider";
import {
  PANEL_HOST,
  SAW_LANDING_KEY,
  sendVisitorToLanding,
} from "./landingGate";

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  localStorage.clear();
});

const ORIGIN = "https://api.test";
const ME: Me = {
  operatorId: "op_1",
  businessId: "biz_1",
  phone: "5512345678",
  channel: "en-corto",
  clientChannel: "template",
  unconfirmedAlertHours: 0,
  canCharge: true,
};

describe("cerrar la sesión del panel (cookie)", () => {
  it("pega a /auth/logout del origen del api, con cookie y fuera de /v1", async () => {
    const calls: Array<{ url: string; method?: string; credentials?: string }> =
      [];
    const logout = createCookieLogout(ORIGIN, (async (
      url: string,
      init?: RequestInit,
    ) => {
      calls.push({ url, method: init?.method, credentials: init?.credentials });
      return new Response(JSON.stringify({ status: "logged_out" }), {
        status: 200,
      });
    }) as typeof fetch);
    await logout();
    expect(calls).toEqual([
      { url: `${ORIGIN}/auth/logout`, method: "POST", credentials: "include" },
    ]);
  });

  it("un 401 cuenta como cerrada; un 5xx o la falta de red no", async () => {
    const make = (status: number | "network") =>
      createCookieLogout(ORIGIN, (async () => {
        if (status === "network") throw new TypeError("fail");
        return new Response(null, { status });
      }) as typeof fetch);
    await expect(make(401)()).resolves.toBeUndefined();
    await expect(make(500)()).rejects.toThrow(/No pude cerrar tu sesión/);
    await expect(make("network")()).rejects.toThrow(/Sin conexión/);
  });
});

function Probe() {
  const { state, logout } = useAuth();
  const [error, setError] = useState("");
  return (
    <>
      <p data-testid="status">{state.status}</p>
      <p data-testid="error">{error}</p>
      <button
        type="button"
        onClick={() => void logout().catch((e: Error) => setError(e.message))}
      >
        Salir
      </button>
    </>
  );
}

function setup(options: {
  mode: "cookie" | "bearer";
  endCookieSession?: () => Promise<void>;
}) {
  const requests: string[] = [];
  const tokens = new TokenStore();
  const base = `${ORIGIN}/v1`;
  const transport = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = new Request(input as Request, init);
      const path = new URL(req.url).pathname;
      requests.push(`${req.method} ${path}`);
      if (path === "/v1/me")
        return new Response(JSON.stringify(ME), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      if (path === "/v1/auth/refresh")
        return new Response(
          JSON.stringify({
            accessToken: "a",
            accessExpiresAt: new Date(Date.now() + 600_000).toISOString(),
            refreshToken: "r2",
            refreshExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
            scope: "operator",
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      return new Response(null, { status: 204 });
    },
  );
  if (options.mode === "bearer")
    tokens.set({
      accessToken: "a",
      accessExpiresAt: new Date(Date.now() + 600_000).toISOString(),
      refreshToken: "r",
      refreshExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      scope: "operator",
    });
  const auth = createAuthClient({
    baseUrl: base,
    tokens,
    credentials: "include",
    fetch: transport as unknown as typeof fetch,
  });
  const endCookieSession = vi.fn(options.endCookieSession ?? (async () => {}));
  const runtime: Runtime = {
    api: createApi(base, auth.fetch),
    auth,
    tokens,
    base,
    mock: false,
    cookieCapable: true,
    endCookieSession,
    onAuthLost: () => () => {},
  };
  render(
    <RuntimeContext.Provider value={runtime}>
      <AuthProvider>
        <Probe />
      </AuthProvider>
    </RuntimeContext.Provider>,
  );
  return { requests, endCookieSession };
}

describe("AuthProvider.logout", () => {
  it("con la cookie del panel llama al cierre del panel, no al de /v1", async () => {
    const { requests, endCookieSession } = setup({ mode: "cookie" });
    await vi.waitFor(() =>
      expect(screen.getByTestId("status").textContent).toBe("operator"),
    );
    await userEvent.click(screen.getByRole("button", { name: "Salir" }));
    await vi.waitFor(() =>
      expect(screen.getByTestId("status").textContent).toBe("anon"),
    );
    expect(endCookieSession).toHaveBeenCalledOnce();
    expect(requests).not.toContain("POST /v1/auth/logout");
  });

  it("si el servidor no cierra la cookie, la sesión sigue y se avisa", async () => {
    const { endCookieSession } = setup({
      mode: "cookie",
      endCookieSession: async () => {
        throw new Error("No pude cerrar tu sesión. Intenta de nuevo.");
      },
    });
    await vi.waitFor(() =>
      expect(screen.getByTestId("status").textContent).toBe("operator"),
    );
    await userEvent.click(screen.getByRole("button", { name: "Salir" }));
    await vi.waitFor(() =>
      expect(screen.getByTestId("error").textContent).toContain(
        "No pude cerrar tu sesión",
      ),
    );
    expect(endCookieSession).toHaveBeenCalledOnce();
    expect(screen.getByTestId("status").textContent).toBe("operator");
  });

  it("con tokens (bearer) sigue usando POST /v1/auth/logout", async () => {
    const { requests, endCookieSession } = setup({ mode: "bearer" });
    await vi.waitFor(() =>
      expect(screen.getByTestId("status").textContent).toBe("operator"),
    );
    await userEvent.click(screen.getByRole("button", { name: "Salir" }));
    await vi.waitFor(() =>
      expect(screen.getByTestId("status").textContent).toBe("anon"),
    );
    expect(requests).toContain("POST /v1/auth/logout");
    expect(endCookieSession).not.toHaveBeenCalled();
  });

  it("después de cerrar sesión, abrir /app/ lleva al login, no a la landing", async () => {
    setup({ mode: "bearer" });
    await vi.waitFor(() =>
      expect(screen.getByTestId("status").textContent).toBe("operator"),
    );
    localStorage.clear();
    await userEvent.click(screen.getByRole("button", { name: "Salir" }));
    await vi.waitFor(() =>
      expect(screen.getByTestId("status").textContent).toBe("anon"),
    );
    expect(localStorage.getItem(SAW_LANDING_KEY)).toBe("1");
    const replace = vi.fn();
    const sent = sendVisitorToLanding({
      location: {
        hostname: PANEL_HOST,
        pathname: "/app/",
        search: "",
        hash: "",
      },
      history: { replaceState: vi.fn() },
      referrer: "",
      storage: localStorage,
      hasSession: new TokenStore().hasSession(),
      replace,
    });
    expect(sent).toBe(false);
    expect(replace).not.toHaveBeenCalled();
  });

  it("al entrar se guarda la marca: otra pestaña sin sesión va al login", async () => {
    setup({ mode: "bearer" });
    await vi.waitFor(() =>
      expect(screen.getByTestId("status").textContent).toBe("operator"),
    );
    expect(localStorage.getItem(SAW_LANDING_KEY)).toBe("1");
  });
});
