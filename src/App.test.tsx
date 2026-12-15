import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import viteConfig from "../vite.config";
import { App, routerBasename } from "./App";
import { RuntimeContext } from "./app/context";
import { createRuntime } from "./app/runtime";
import { AuthProvider } from "./auth/AuthProvider";

afterEach(() => {
  cleanup();
  sessionStorage.clear();
});

describe("ruta base", () => {
  it("se publica en /app/ y el router cuelga de /app", () => {
    expect(viteConfig.base).toBe("/app/");
    expect(routerBasename("/app/")).toBe("/app");
    expect(routerBasename("/")).toBe("");
  });
});

describe("dashboard con el simulador", () => {
  it("entra con código por WhatsApp y muestra el día con lo confirmado por el banco", async () => {
    const runtime = await createRuntime();
    expect(runtime.mock).toBe(true);
    render(
      <RuntimeContext.Provider value={runtime}>
        <AuthProvider>
          <App />
        </AuthProvider>
      </RuntimeContext.Provider>,
    );
    const user = userEvent.setup();
    await user.type(
      await screen.findByLabelText("Teléfono (10 dígitos)"),
      "55 1234 5678",
    );
    await user.click(
      screen.getByRole("button", { name: "Mandarme el código" }),
    );
    await user.type(
      await screen.findByLabelText("Código de 6 dígitos"),
      "123456",
    );
    await user.click(screen.getByRole("button", { name: "Entrar" }));

    // La casa es el chat con tu equipo; el día en corto va al lado.
    expect(
      await screen.findByRole("heading", { name: "Chat con tu equipo" }),
    ).toBeTruthy();
    expect(await screen.findByText("Van 11 de 12")).toBeTruthy();
    expect(screen.getByText("$6,050")).toBeTruthy();
    // La agenda del día sigue a un clic, desde «Más».
    await user.click(
      within(screen.getByRole("navigation", { name: "Secciones" })).getByRole(
        "link",
        { name: /^Más/ },
      ),
    );
    await user.click(await screen.findByRole("link", { name: /^Agenda/ }));
    expect(await screen.findByText("Hoy", { selector: "h1" })).toBeTruthy();
    const tally = await screen.findByText(/^Van/, { selector: ".tally *" });
    expect(tally.textContent).toBe("Van 11 de 12");
    // Luis mandó captura: sigue pendiente.
    const luis = screen.getByText("Luis Peña").closest("a");
    expect(luis?.textContent).toContain("Pendiente");
    expect(luis?.textContent).not.toContain("¡Ya cayó!");
    expect(sessionStorage.getItem("encorto.session")).toContain("refreshToken");
  });
});
