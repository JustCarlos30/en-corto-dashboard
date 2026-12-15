import { cleanup, render, screen } from "@testing-library/react";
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
  it("entra con Google y muestra el día con lo confirmado por el banco", async () => {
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
    await user.click(
      await screen.findByRole("button", { name: "Entrar con Google" }),
    );

    expect(await screen.findByText("Hoy", { selector: "h1" })).toBeTruthy();
    const tally = await screen.findByText(/Van/);
    expect(tally.textContent).toBe("Van 11 de 12");
    expect(screen.getByText("$6,050")).toBeTruthy();
    // Luis mandó captura: sigue pendiente.
    const luis = screen.getByText("Luis Peña").closest("a");
    expect(luis?.textContent).toContain("Pendiente");
    expect(luis?.textContent).not.toContain("¡Ya cayó!");
    expect(sessionStorage.getItem("encorto.session")).toContain("refreshToken");
  });
});
