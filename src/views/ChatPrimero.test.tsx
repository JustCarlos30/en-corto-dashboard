// El dashboard como chat con tu equipo: el equipo arriba abre su historial,
// Feed, Finanzas, Conectores, Contenido y Apariencia, contra el simulador.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mountApp, resetApp } from "../test/harness";

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  cleanup();
  resetApp();
  localStorage.clear();
});

const rail = () => screen.findByRole("navigation", { name: "Secciones" });

describe("la casa es el chat", () => {
  it("abre en el chat, con el equipo arriba trabajando en lo por aprobar", async () => {
    await mountApp({ path: "/" });
    expect(
      await screen.findByRole("heading", { name: "Chat con tu equipo" }),
    ).toBeTruthy();
    const team = await screen.findByRole("link", { name: /^Tu equipo\./ });
    await waitFor(() =>
      expect(team.getAttribute("aria-label")).toMatch(/por aprobar/),
    );
    // Lo que pidió un paciente espera su sí dentro de la conversación.
    expect(
      await screen.findByText("Un paciente pide cambiar su cita"),
    ).toBeTruthy();
    // El riel cuenta lo por aprobar en «Chat».
    const chat = within(await rail()).getByRole("link", { name: /^Chat/ });
    expect(within(chat).getByText(/por aprobar/)).toBeTruthy();
  });

  it("tocar al equipo abre lo que ha hecho, firmado por agente y filtrable", async () => {
    const { user } = await mountApp({ path: "/" });
    await user.click(await screen.findByRole("link", { name: /^Tu equipo\./ }));
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Actividad del equipo",
      }),
    ).toBeTruthy();
    const list = await screen.findByRole("list", {
      name: "Historial del equipo",
    });
    expect(within(list).getAllByText("¡Ya cayó!").length).toBeGreaterThan(0);
    expect(within(list).getAllByText("Por aprobar").length).toBeGreaterThan(0);
    await user.click(screen.getByRole("button", { name: /^El Recordatorio/ }));
    const filtered = await screen.findByRole("list", {
      name: "Historial del equipo",
    });
    expect(within(filtered).queryByText("¡Ya cayó!")).toBeNull();
    expect(within(filtered).getAllByText("El Recordatorio").length).toBe(
      within(filtered)
        .getAllByRole("listitem")
        .filter((li) => li.classList.contains("history-task")).length,
    );
  });
});

describe("Feed y Finanzas", () => {
  it("el Feed junta los «¡Ya cayó!» y los cobros enviados", async () => {
    const { user } = await mountApp({ path: "/" });
    await user.click(within(await rail()).getByRole("link", { name: /^Feed/ }));
    const feed = await screen.findByRole("list", { name: "Lo que ha caído" });
    expect(within(feed).getAllByText("¡Ya cayó!").length).toBeGreaterThan(0);
    expect(within(feed).getAllByText("Cobro enviado").length).toBeGreaterThan(
      0,
    );
    await user.click(screen.getByRole("button", { name: "Pagos" }));
    expect(within(feed).queryByText("Cobro enviado")).toBeNull();
  });

  it("Finanzas: lo confirmado por el banco y «Van X de N» de hoy", async () => {
    const { user } = await mountApp({ path: "/finanzas" });
    await user.click(await screen.findByRole("button", { name: "Hoy" }));
    expect(await screen.findByText("Van 11 de 12")).toBeTruthy();
    expect(screen.getByText("$6,050", { selector: ".money-big" })).toBeTruthy();
    expect(
      screen.getByRole("list", { name: /^Confirmado por día, últimos 7 días/ }),
    ).toBeTruthy();
  });
});

describe("Conectores, Contenido y Apariencia", () => {
  it("el banco y el calendario con su estado real; Gmail y Drive solo próximamente", async () => {
    await mountApp({ path: "/conectores" });
    const bank = (
      await screen.findByRole("heading", { name: "Cuenta bancaria para CoDi" })
    ).closest("section") as HTMLElement;
    expect(within(bank).getByText("Activa")).toBeTruthy();
    const calendar = (
      await screen.findByRole("heading", { name: "Google Calendar" })
    ).closest("section") as HTMLElement;
    expect(
      await within(calendar).findByRole("button", { name: "Conectar" }),
    ).toBeTruthy();
    expect(screen.getByText(/WhatsApp con tus pacientes/)).toBeTruthy();
    for (const name of ["Gmail", "Google Drive"]) {
      const card = screen.getByText(name).closest("li") as HTMLElement;
      expect(within(card).getByText("Próximamente")).toBeTruthy();
      expect(within(card).queryByRole("button")).toBeNull();
      expect(within(card).queryByText(/Conectad/)).toBeNull();
    }
  });

  it("Creación de contenido dice que viene y no finge hacer nada", async () => {
    await mountApp({ path: "/contenido" });
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Creación de contenido",
      }),
    ).toBeTruthy();
    expect(screen.getByText("Próximamente")).toBeTruthy();
    expect(screen.getByText(/todavía no hace nada/)).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("Apariencia guarda el tema en el navegador y lo pinta", async () => {
    const { user } = await mountApp({ path: "/apariencia" });
    await user.click(await screen.findByRole("radio", { name: /^Claro/ }));
    expect(localStorage.getItem("encorto.theme")).toBe("light");
    expect(document.documentElement.dataset.theme).toBe("light");
    await user.click(screen.getByRole("radio", { name: /^Oscuro/ }));
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(localStorage.getItem("encorto.theme")).toBe("dark");
  });

  it("«Más» lleva a todo lo demás, sin rutas muertas", async () => {
    const { user } = await mountApp({ path: "/mas" });
    // «Agenda» también está en el riel: aquí se entra por la de «Más».
    await user.click(
      await screen.findByRole("link", { name: /^Agenda.*día por día/ }),
    );
    expect(
      await screen.findByRole("heading", { level: 1, name: "Hoy" }),
    ).toBeTruthy();
  });
});
