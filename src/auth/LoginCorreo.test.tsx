import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../App";
import { createAuthClient } from "../api/authFetch";
import { createApi } from "../api/client";
import { createMockBackend, type MockBackend } from "../api/mock/server";
import { TokenStore } from "../api/tokens";
import { RuntimeContext } from "../app/context";
import type { Runtime } from "../app/runtime";
import { AuthProvider } from "./AuthProvider";
import {
  PASSWORD_LIMITED,
  PASSWORD_OTHER,
  PASSWORD_WRONG,
  passwordFailureMessage,
  passwordLoginOffered,
} from "./password";

let backend: MockBackend | null = null;

afterEach(() => {
  cleanup();
  backend?.stop();
  backend = null;
  sessionStorage.clear();
  window.history.replaceState(null, "", "/");
});

const base = `${window.location.origin}/v1`;
type Override = (req: Request) => Response | undefined | Promise<Response>;

function setup(override?: Override) {
  backend = createMockBackend({ payEveryMs: 0, replyDelayMs: 0 });
  const real = backend;
  const bodies: string[] = [];
  const transport = async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input as Request, init);
    if (new URL(req.url).pathname.endsWith("/auth/password"))
      bodies.push(await req.clone().text());
    return (await override?.(req)) ?? real.fetch(req);
  };
  const tokens = new TokenStore();
  const auth = createAuthClient({
    baseUrl: base,
    tokens,
    credentials: "omit",
    fetch: transport as typeof fetch,
  });
  const runtime: Runtime = {
    api: createApi(base, auth.fetch),
    auth,
    tokens,
    base,
    mock: false,
    cookieCapable: false,
    endCookieSession: async () => {},
    onAuthLost: () => () => {},
  };
  return { runtime, bodies };
}

function renderApp(runtime: Runtime) {
  render(
    <RuntimeContext.Provider value={runtime}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </RuntimeContext.Provider>,
  );
}

const reply = (status: number, body: unknown = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

const methods =
  (password: boolean): Override =>
  (req) =>
    req.url.endsWith("/auth/methods")
      ? reply(200, { google: true, password })
      : undefined;

async function openForm() {
  fireEvent.click(await screen.findByText("Entrar con correo"));
  return {
    email: (await screen.findByLabelText("Correo")) as HTMLInputElement,
    pass: screen.getByLabelText("Contraseña") as HTMLInputElement,
  };
}

function fill(email: string, pass: string) {
  fireEvent.change(screen.getByLabelText("Correo"), {
    target: { value: email },
  });
  fireEvent.change(screen.getByLabelText("Contraseña"), {
    target: { value: pass },
  });
}

describe("passwordLoginOffered", () => {
  it.each([
    ["password true", () => reply(200, { google: true, password: true }), true],
    [
      "password false",
      () => reply(200, { google: true, password: false }),
      false,
    ],
    ["404 (servidor viejo)", () => reply(404), false],
    ["500", () => reply(500), false],
    [
      "sin red",
      () => {
        throw new TypeError("offline");
      },
      false,
    ],
  ])("%s", async (_name, make, expected) => {
    const { runtime } = setup((req) =>
      req.url.endsWith("/auth/methods") ? make() : undefined,
    );
    expect(await passwordLoginOffered(runtime.api)).toBe(expected);
  });
});

describe("passwordFailureMessage", () => {
  it("mapea 401, 429 y lo demás", () => {
    expect(passwordFailureMessage(401)).toBe(PASSWORD_WRONG);
    expect(passwordFailureMessage(429)).toBe(PASSWORD_LIMITED);
    expect(passwordFailureMessage(404)).toBe(PASSWORD_OTHER);
    expect(passwordFailureMessage(500)).toBe(PASSWORD_OTHER);
  });
});

describe("Entrar con correo", () => {
  it("sin password en methods no aparece el enlace", async () => {
    renderApp(setup(methods(false)).runtime);
    await screen.findByRole("button", { name: "Entrar con Google" });
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText("Entrar con correo")).toBe(null);
  });

  it("con password aparece, Google sigue primero y el formulario enfoca el correo", async () => {
    renderApp(setup(methods(true)).runtime);
    const { email, pass } = await openForm();
    expect(email.type).toBe("email");
    expect(email.autocomplete).toBe("username");
    expect(pass.type).toBe("password");
    expect(pass.autocomplete).toBe("current-password");
    expect(document.activeElement).toBe(email);
    expect(
      screen.getByRole("button", { name: "Entrar con Google" }),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Mostrar" }));
    expect(pass.type).toBe("text");
  });

  it("operator: entra al día y manda deviceLabel", async () => {
    const { runtime, bodies } = setup(methods(true));
    renderApp(runtime);
    await openForm();
    fill("demo@example.com", "demo-demo");
    fireEvent.submit(
      screen
        .getByRole("button", { name: "Entrar" })
        .closest("form") as HTMLFormElement,
    );
    expect(
      await screen.findByPlaceholderText("Escribe a tu equipo…"),
    ).toBeTruthy();
    const sent = JSON.parse(bodies[0] ?? "{}");
    expect(sent.email).toBe("demo@example.com");
    expect(sent.deviceLabel).toMatch(/^Dashboard/);
    expect(sessionStorage.getItem("encorto.session")).toContain("refreshToken");
    expect(sessionStorage.getItem("encorto.session")).not.toContain(
      "demo-demo",
    );
  });

  it("scope signup sigue al alta", async () => {
    const pair = {
      accessToken: "a".repeat(43),
      accessExpiresAt: new Date(Date.now() + 600_000).toISOString(),
      refreshToken: "r".repeat(43),
      refreshExpiresAt: new Date(Date.now() + 6_000_000).toISOString(),
      scope: "signup",
    };
    renderApp(
      setup((req) =>
        req.url.endsWith("/auth/methods")
          ? reply(200, { google: true, password: true })
          : req.url.endsWith("/auth/password")
            ? reply(200, pair)
            : undefined,
      ).runtime,
    );
    await openForm();
    fill("nueva@example.com", "x");
    fireEvent.click(screen.getByRole("button", { name: "Entrar" }));
    expect(
      await screen.findByRole("heading", { name: "¿Cómo te llamas?" }),
    ).toBeTruthy();
  });

  it.each([
    [401, PASSWORD_WRONG],
    [429, PASSWORD_LIMITED],
    [404, PASSWORD_OTHER],
    [500, PASSWORD_OTHER],
  ])(
    "respuesta %s muestra el mensaje en un alert y conserva el formulario",
    async (status, text) => {
      renderApp(
        setup((req) =>
          req.url.endsWith("/auth/methods")
            ? reply(200, { google: true, password: true })
            : req.url.endsWith("/auth/password")
              ? reply(status)
              : undefined,
        ).runtime,
      );
      await openForm();
      fill("demo@example.com", "mala");
      fireEvent.click(screen.getByRole("button", { name: "Entrar" }));
      const alert = await screen.findByRole("alert");
      expect(alert.textContent).toBe(text);
      await waitFor(() =>
        expect(
          (screen.getByRole("button", { name: "Entrar" }) as HTMLButtonElement)
            .disabled,
        ).toBe(false),
      );
    },
  );

  it("sin red muestra el mensaje genérico", async () => {
    renderApp(
      setup((req) => {
        if (req.url.endsWith("/auth/methods"))
          return reply(200, { google: true, password: true });
        if (req.url.endsWith("/auth/password")) throw new TypeError("offline");
        return undefined;
      }).runtime,
    );
    await openForm();
    fill("demo@example.com", "x");
    fireEvent.click(screen.getByRole("button", { name: "Entrar" }));
    expect((await screen.findByRole("alert")).textContent).toBe(PASSWORD_OTHER);
  });

  it("el simulador rechaza otra contraseña con 401", async () => {
    renderApp(setup().runtime);
    await openForm();
    fill("demo@example.com", "otra");
    fireEvent.click(screen.getByRole("button", { name: "Entrar" }));
    expect((await screen.findByRole("alert")).textContent).toBe(PASSWORD_WRONG);
  });
});
