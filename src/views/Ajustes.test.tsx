import { cleanup, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mountApp, resetApp } from "../test/harness";

afterEach(() => {
  cleanup();
  resetApp();
  vi.restoreAllMocks();
});

const posted = (seen: Array<{ method: string; path: string }>, path: string) =>
  seen.some((r) => r.method === "POST" && r.path === path);

describe("Ajustes: conectar el calendario", () => {
  it("con el código del número (bearer) lo dice y no abre ninguna ventana", async () => {
    const open = vi.spyOn(window, "open");
    const { seen } = await mountApp({
      path: "/ajustes",
      mock: false,
      cookieCapable: false,
    });
    const notice = await screen.findByText(/todavía no se puede conectar/);
    expect(notice.textContent).toContain("Google Calendar");
    // Sin VITE_API_URL el origen del api es el de la página.
    expect(
      screen
        .getByRole("link", { name: window.location.host })
        .getAttribute("href"),
    ).toBe(`${window.location.origin}/app/ajustes`);
    expect(screen.queryByRole("button", { name: "Conectar" })).toBeNull();
    expect(open).not.toHaveBeenCalled();
    expect(posted(seen, "/v1/connections/google-calendar/connect")).toBe(false);
  });

  it("en el mismo origen del api explica cómo entrar con Google", async () => {
    await mountApp({ path: "/ajustes", mock: false, cookieCapable: true });
    expect(
      await screen.findByText(/Cierra sesión, entra con Google/),
    ).toBeTruthy();
  });

  it("con la cookie del panel sigue conectando y cierra la ventana si el api dice 501", async () => {
    const popup = { close: vi.fn(), location: { href: "" }, opener: {} };
    const open = vi
      .spyOn(window, "open")
      .mockReturnValue(popup as unknown as Window);
    const { user, seen } = await mountApp({
      path: "/ajustes",
      session: "cookie",
      mock: false,
      intercept: (req) =>
        req.method === "POST" && new URL(req.url).pathname.endsWith("/connect")
          ? new Response(
              JSON.stringify({
                error: {
                  code: "unavailable",
                  message: "Conecta desde el panel.",
                },
              }),
              { status: 501, headers: { "content-type": "application/json" } },
            )
          : undefined,
    });
    await user.click(await screen.findByRole("button", { name: "Conectar" }));
    expect(open).toHaveBeenCalled();
    expect(
      await screen.findByText(/todavía no se puede conectar/),
    ).toBeTruthy();
    expect(popup.close).toHaveBeenCalled();
    expect(posted(seen, "/v1/connections/google-calendar/connect")).toBe(true);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("en el simulador se puede probar la conexión", async () => {
    await mountApp({ path: "/ajustes", mock: true });
    expect(
      await screen.findByRole("button", { name: "Conectar" }),
    ).toBeTruthy();
  });
});

describe("Ajustes: cerrar sesión de la cookie del panel", () => {
  it("pide al servidor que borre la cookie y vuelve a la entrada", async () => {
    const { user, endCookieSession } = await mountApp({
      path: "/ajustes",
      session: "cookie",
    });
    await user.click(
      await screen.findByRole("button", { name: "Cerrar sesión" }),
    );
    expect(endCookieSession).toHaveBeenCalledOnce();
    expect(await screen.findByText("Cerraste sesión.")).toBeTruthy();
  });

  it("si el servidor no la cierra, avisa y no dice que cerró", async () => {
    const { user, endCookieSession } = await mountApp({
      path: "/ajustes",
      session: "cookie",
    });
    endCookieSession.mockRejectedValueOnce(new Error("x"));
    await user.click(
      await screen.findByRole("button", { name: "Cerrar sesión" }),
    );
    expect((await screen.findByRole("alert")).textContent).toContain(
      "Algo falló",
    );
    expect(screen.queryByText("Cerraste sesión.")).toBeNull();
  });
});

describe("Ajustes: confirmar antes de borrar", () => {
  it("olvidar un recuerdo pregunta primero y «No» no borra nada", async () => {
    const { user, seen } = await mountApp({ path: "/ajustes" });
    const memory = (
      await screen.findByRole("heading", {
        name: "Lo que recuerda el asistente",
      })
    ).closest("section") as HTMLElement;
    const forget = (
      await within(memory).findAllByRole("button", {
        name: "Olvidar",
      })
    )[0] as HTMLElement;
    await user.click(forget);
    expect(within(memory).getByText(/¿Olvidar «/)).toBeTruthy();
    expect(seen.some((r) => r.method === "DELETE")).toBe(false);

    await user.click(within(memory).getByRole("button", { name: "No" }));
    expect(seen.some((r) => r.method === "DELETE")).toBe(false);
    expect(document.activeElement).toBe(
      within(memory).getAllByRole("button", { name: "Olvidar" })[0],
    );

    const before = within(memory).getAllByRole("button", {
      name: "Olvidar",
    }).length;
    await user.click(
      within(memory).getAllByRole("button", {
        name: "Olvidar",
      })[0] as HTMLElement,
    );
    await user.click(
      within(memory).getByRole("button", { name: "Sí, olvidar" }),
    );
    await vi.waitFor(() =>
      expect(
        within(memory).getAllByRole("button", { name: "Olvidar" }).length,
      ).toBe(before - 1),
    );
    expect(seen.some((r) => r.method === "DELETE")).toBe(true);
  });

  it("cerrar la sesión de otro dispositivo pide confirmar", async () => {
    const { user, seen } = await mountApp({ path: "/ajustes" });
    const sessions = (
      await screen.findByRole("heading", {
        name: "Sesiones abiertas",
      })
    ).closest("section") as HTMLElement;
    await user.click(
      await within(sessions).findByRole("button", { name: "Cerrar" }),
    );
    expect(within(sessions).getByText(/¿Cerrar la sesión de/)).toBeTruthy();
    expect(seen.some((r) => r.method === "DELETE")).toBe(false);
    await user.click(
      within(sessions).getByRole("button", { name: "Sí, cerrar" }),
    );
    await vi.waitFor(() =>
      expect(seen.some((r) => r.method === "DELETE")).toBe(true),
    );
  });
});
