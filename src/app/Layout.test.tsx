import { cleanup, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { mountApp, resetApp } from "../test/harness";
import { titleFor } from "./Layout";

afterEach(() => {
  cleanup();
  resetApp();
});

describe("título por pantalla", () => {
  it("asigna un título a cada ruta, la más específica primero", () => {
    expect(titleFor("/")).toBe("Hoy");
    expect(titleFor("/nuevo")).toBe("Nuevo");
    expect(titleFor("/cobros")).toBe("Cobros");
    expect(titleFor("/cobros/cob_1")).toBe("Cobro");
    expect(titleFor("/pacientes")).toBe("Pacientes");
    expect(titleFor("/pacientes/abc")).toBe("Paciente");
    expect(titleFor("/ajustes")).toBe("Ajustes");
  });

  it("cambia el título de la pestaña al navegar", async () => {
    const { user } = await mountApp({ path: "/" });
    await waitFor(() => expect(document.title).toBe("Hoy · En Corto"));
    await user.click(screen.getByRole("link", { name: "Pacientes" }));
    await waitFor(() => expect(document.title).toBe("Pacientes · En Corto"));
    await user.click(screen.getByRole("link", { name: "Nuevo" }));
    await waitFor(() => expect(document.title).toBe("Nuevo · En Corto"));
  });
});
