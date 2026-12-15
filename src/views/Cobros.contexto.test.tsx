import { cleanup, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ApiError, errorMessage, isUnavailable } from "../api/client";
import { mountApp, resetApp } from "../test/harness";

afterEach(() => {
  cleanup();
  resetApp();
});

describe("detalle de la cita", () => {
  it("ofrece reagendar y escribirle al paciente", async () => {
    const { user } = await mountApp({ path: "/cobros" });
    await user.click(
      (await screen.findAllByText("Luis Peña"))[0] as HTMLElement,
    );
    const actions = (
      await screen.findByRole("heading", { name: "Acciones" })
    ).closest("section") as HTMLElement;
    expect(
      within(actions).getByRole("link", { name: "Reagendar" }),
    ).toBeTruthy();
    expect(
      within(actions)
        .getByRole("link", { name: "Escribirle a Luis Peña" })
        .getAttribute("href"),
    ).toMatch(/^\/nuevo\?tipo=mensaje&paciente=/);
  });

  it("una cita ya pagada también se puede reagendar y el pago lo firma El Banco", async () => {
    const { user } = await mountApp({ path: "/cobros" });
    await user.click(
      (await screen.findAllByText("Ana López"))[0] as HTMLElement,
    );
    expect(await screen.findByRole("link", { name: "Reagendar" })).toBeTruthy();
    const verified = (await screen.findByText("Confirmado por el banco"))
      .nextElementSibling;
    expect(verified?.querySelector(".agent-tag")?.textContent).toBe("El Banco");
  });
});

describe("503 unavailable", () => {
  it("se reconoce y se dice con calma", () => {
    const error = new ApiError("unavailable", "x", 503, 60);
    expect(isUnavailable(error)).toBe(true);
    expect(errorMessage(error)).toMatch(/No disponible por ahora/);
    expect(isUnavailable(new ApiError("unavailable", "x", 500))).toBe(false);
  });
});
