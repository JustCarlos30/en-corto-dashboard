import { cleanup, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { mountApp, resetApp } from "../test/harness";

afterEach(() => {
  cleanup();
  resetApp();
});

describe("Tu equipo", () => {
  it("presenta los seis roles con lo que hacen y lo que nunca hacen sin ti", async () => {
    const { user } = await mountApp({ path: "/" });
    const rail = await screen.findByRole("navigation", { name: "Secciones" });
    await user.click(within(rail).getByRole("link", { name: /^Más/ }));
    await user.click(
      await screen.findByRole("link", { name: /^Quién es quién/ }),
    );
    expect(
      await screen.findByRole("heading", { level: 1, name: "Tu equipo" }),
    ).toBeTruthy();
    const cards = screen
      .getAllByRole("listitem")
      .filter((li) => li.closest(".team"));
    expect(
      cards.map((c) => within(c).getByRole("heading").textContent),
    ).toEqual([
      "En Corto",
      "La Agenda",
      "Quién es quién",
      "Memoria",
      "El Banco",
      "El Recordatorio",
    ]);
    for (const card of cards)
      expect(within(card).getByText("Nunca:")).toBeTruthy();
    // Honesto: son roles de un asistente y El Banco no es IA.
    expect(screen.getByText(/roles de un mismo asistente/)).toBeTruthy();
    expect(
      screen.getAllByText(/no es inteligencia artificial/i).length,
    ).toBeGreaterThan(0);
  });
});

describe("Chat firmado por el equipo", () => {
  it("habla En Corto; el «¡Ya cayó!» del historial lo firma El Banco", async () => {
    await mountApp({ path: "/chat" });
    const log = await screen.findByRole("log");
    await screen.findByText(/Hoy tienes 12 citas/);
    const names = Array.from(log.querySelectorAll(".bubble-from")).map(
      (n) => n.textContent,
    );
    expect(names).toContain("En Corto");
    // El pago que cayó no es una burbuja más: es un bloque firmado por El Banco.
    const event = within(log)
      .getByText(/¡Ya cayó! Ana López pagó/)
      .closest(".chat-event");
    expect(event?.querySelector(".chat-event-head strong")?.textContent).toBe(
      "El Banco",
    );
    expect(
      within(event as HTMLElement).getByRole("link", {
        name: "Ver lo que ha caído",
      }),
    ).toBeTruthy();
    // Los mensajes de la operadora no llevan rol.
    expect(
      within(log)
        .getByText("Cobra a mis pacientes de hoy")
        .closest(".bubble")
        ?.querySelector(".bubble-from"),
    ).toBeNull();
  });
});
