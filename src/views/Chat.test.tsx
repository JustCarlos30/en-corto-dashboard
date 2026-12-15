import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mountApp, resetApp } from "../test/harness";

const scrolled = vi.fn();

beforeEach(() => {
  scrolled.mockClear();
  Element.prototype.scrollIntoView = scrolled;
});
afterEach(() => {
  cleanup();
  resetApp();
});

describe("Chat", () => {
  it("abre en el último mensaje y no lleva marcas de canal", async () => {
    await mountApp({ path: "/chat" });
    await screen.findByText(/Falta Luis/);
    await waitFor(() => expect(scrolled).toHaveBeenCalled());
    const log = screen.getByRole("log");
    expect(within(log).queryByText(/WhatsApp/)).toBeNull();
    expect(within(log).queryByText(/Dashboard/)).toBeNull();
  });

  it("la propuesta llega dentro de la conversación y se aprueba ahí, sin aviso aparte", async () => {
    const { user } = await mountApp({ path: "/chat" });
    await screen.findByText(/Falta Luis/);
    await user.type(
      screen.getByLabelText("Mensaje para En Corto"),
      "Recuérdale a Luis Peña",
    );
    await user.click(screen.getByRole("button", { name: "Enviar" }));
    await screen.findByText(/Te dejo el recordatorio para aprobar/);
    // La propuesta anterior quedó reemplazada: solo la nueva se puede aprobar.
    await screen.findByText("Reemplazado por un plan nuevo");
    const approve = await screen.findByRole("button", { name: "Aprobar todo" });
    const card = approve.closest("article") as HTMLElement;
    expect(card).toBeTruthy();
    // En el chat no hay aviso aparte de «plan nuevo».
    expect(screen.queryByText("Hay un plan nuevo para aprobar.")).toBeNull();
    await user.click(
      within(card).getByRole("button", { name: "Aprobar todo" }),
    );
    await waitFor(() =>
      expect(
        within(card).queryByRole("button", { name: "Aprobar todo" }),
      ).toBeNull(),
    );
  });
});
