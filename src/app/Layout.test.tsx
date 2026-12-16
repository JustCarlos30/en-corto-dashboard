import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { vocab } from "../lib/business";
import { mountApp, resetApp } from "../test/harness";
import { titleFor } from "./Layout";

afterEach(() => {
  cleanup();
  resetApp();
});

describe("título por pantalla", () => {
  it("asigna un título a cada ruta, la más específica primero", () => {
    expect(titleFor("/")).toBe("Chat");
    expect(titleFor("/agenda")).toBe("Agenda");
    expect(titleFor("/feed")).toBe("Feed");
    expect(titleFor("/finanzas")).toBe("Finanzas");
    expect(titleFor("/historial")).toBe("Actividad del equipo");
    expect(titleFor("/contenido")).toBe("Creación de contenido");
    expect(titleFor("/nuevo")).toBe("Nuevo");
    expect(titleFor("/cobros")).toBe("Cobros");
    expect(titleFor("/cobros/cob_1")).toBe("Cobro");
    // «Pacientes» sigue al giro; sin giro, «Clientes».
    expect(titleFor("/pacientes")).toBe("Clientes");
    expect(titleFor("/pacientes/abc")).toBe("Cliente");
    expect(titleFor("/pacientes", vocab("consultorio"))).toBe("Pacientes");
    expect(titleFor("/pacientes/abc", vocab("consultorio"))).toBe("Paciente");
    expect(titleFor("/pacientes", vocab("clases"))).toBe("Alumnos");
    expect(titleFor("/ajustes")).toBe("Ajustes");
  });

  it("cambia el título de la pestaña al navegar", async () => {
    const { user } = await mountApp({ path: "/" });
    await waitFor(() => expect(document.title).toBe("Chat · En Corto"));
    const rail = screen.getByRole("navigation", { name: "Secciones" });
    await user.click(within(rail).getByRole("link", { name: /^Feed/ }));
    await waitFor(() => expect(document.title).toBe("Feed · En Corto"));
    await user.click(within(rail).getByRole("link", { name: /^Más/ }));
    await waitFor(() => expect(document.title).toBe("Más · En Corto"));
    await user.click(screen.getByRole("link", { name: /^Pacientes/ }));
    await waitFor(() => expect(document.title).toBe("Pacientes · En Corto"));
    await user.click(within(rail).getByRole("link", { name: /^Más/ }));
    await user.click(screen.getByRole("link", { name: /^Nuevo/ }));
    await waitFor(() => expect(document.title).toBe("Nuevo · En Corto"));
  });
});
