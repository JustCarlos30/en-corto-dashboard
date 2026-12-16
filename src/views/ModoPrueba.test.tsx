// Modo prueba (BANK_ROUTING=on): mientras la CLABE no está activa, los cobros
// llegan a la cuenta de prueba de En Corto. El aviso va arriba del chat y en
// Ajustes; con `canCharge: false` toca el de «solo asistencia», nunca los dos.
import { cleanup, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BankStatus, Me } from "../api/types";
import { mountApp, resetApp } from "../test/harness";

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  cleanup();
  resetApp();
});

const withBank =
  (status: BankStatus, canCharge: boolean, message?: string) =>
  (me: Me): Me => ({
    ...me,
    canCharge,
    bank: { status, message, canRetry: status === "rechazada" },
  });

const TEST_TITLE = /Estás en modo prueba/;
const BLOCKED = /Por ahora solo confirmo asistencia/;
const NOT_ACTIVE: BankStatus[] = [
  "por-registrar",
  "registrando",
  "pendiente",
  "rechazada",
];

describe("modo prueba arriba del chat", () => {
  for (const status of NOT_ACTIVE) {
    it(`${status} y se puede cobrar: aviso de modo prueba con liga a Ajustes`, async () => {
      await mountApp({ path: "/chat", me: withBank(status, true) });
      const title = await screen.findByText(TEST_TITLE);
      const notice = title.closest("p") as HTMLElement;
      expect(notice.textContent).toContain(
        "tus cobros CoDi llegan a una cuenta de prueba de En Corto",
      );
      expect(notice.textContent).toContain("Usa montos chicos.");
      expect(
        screen
          .getByRole("link", { name: "Ver mi CLABE en Ajustes" })
          .getAttribute("href"),
      ).toBe("/ajustes");
      expect(screen.queryByText(BLOCKED)).toBeNull();
    });

    it(`${status} con canCharge false: solo el aviso de asistencia`, async () => {
      await mountApp({ path: "/chat", me: withBank(status, false) });
      expect(await screen.findByText(BLOCKED)).toBeTruthy();
      await screen.findByRole("log");
      expect(screen.queryByText(TEST_TITLE)).toBeNull();
    });
  }

  it("CLABE activa: sin aviso", async () => {
    await mountApp({ path: "/chat", me: withBank("activa", true) });
    await screen.findByRole("log");
    await screen.findByText(/Falta Luis/);
    expect(screen.queryByText(TEST_TITLE)).toBeNull();
    expect(screen.queryByText(BLOCKED)).toBeNull();
  });
});

describe("modo prueba en Ajustes, junto al estado de la CLABE", () => {
  it("pendiente: el estado y la línea de modo prueba", async () => {
    await mountApp({ path: "/ajustes", me: withBank("pendiente", true) });
    const card = (
      await screen.findByRole("heading", { name: "Cuenta bancaria" })
    ).closest("section") as HTMLElement;
    expect(card.textContent).toContain("Activándose");
    expect(card.textContent).toContain("Estás en modo prueba:");
  });

  it("rechazada: conserva el motivo y agrega la línea de modo prueba", async () => {
    await mountApp({
      path: "/ajustes",
      me: withBank("rechazada", true, "La CLABE no corresponde al titular."),
    });
    const card = (
      await screen.findByRole("heading", { name: "Cuenta bancaria" })
    ).closest("section") as HTMLElement;
    expect(card.textContent).toContain("La CLABE no corresponde al titular.");
    expect(card.textContent).toContain("Estás en modo prueba:");
  });

  it("canCharge false: dice que no se cobra, sin modo prueba", async () => {
    await mountApp({ path: "/ajustes", me: withBank("pendiente", false) });
    const card = (
      await screen.findByRole("heading", { name: "Cuenta bancaria" })
    ).closest("section") as HTMLElement;
    expect(card.textContent).toContain("no se cobra nada");
    expect(card.textContent).not.toContain("modo prueba");
  });

  it("activa: sin línea de modo prueba", async () => {
    await mountApp({ path: "/ajustes", me: withBank("activa", true) });
    const card = (
      await screen.findByRole("heading", { name: "Cuenta bancaria" })
    ).closest("section") as HTMLElement;
    expect(card.textContent).toContain("Activa");
    expect(card.textContent).not.toContain("modo prueba");
  });
});
