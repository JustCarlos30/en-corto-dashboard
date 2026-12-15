import { act, cleanup, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { unwrap } from "../api/client";
import { todayMx } from "../lib/format";
import { mountApp, resetApp } from "../test/harness";

afterEach(() => {
  cleanup();
  resetApp();
});

describe("«¡Ya cayó!» con el panel abierto", () => {
  it("avisa con paciente, importe y el «Van X de Y» actualizado, firmado por El Banco", async () => {
    const { backend, runtime } = await mountApp({ path: "/" });
    const agenda = await unwrap(
      runtime.api.GET("/agenda", { params: { query: { day: todayMx() } } }),
    );
    const luis = agenda.items.find((c) => c.patient.alias === "Luis Peña");
    await waitFor(() =>
      expect(screen.getByText(/Van/).textContent).toBe("Van 11 de 12"),
    );
    await screen.findByText("En vivo");
    await act(async () => backend.verifyCharge(luis?.id ?? ""));
    const notice = await screen.findByRole("region", { name: "¡Ya cayó!" });
    expect(within(notice).getByText("¡Ya cayó!")).toBeTruthy();
    expect(
      within(notice).getByText(/Luis Peña pagó \$550 y su cita quedó apartada/),
    ).toBeTruthy();
    expect(
      within(notice).getByText("Van 12 de 12: $6,600 confirmados."),
    ).toBeTruthy();
    expect(within(notice).getByText(/Lo confirmó/)).toBeTruthy();
    expect(within(notice).getByText("El Banco")).toBeTruthy();
    // Se anuncia a lectores de pantalla.
    expect(notice.closest("[aria-live='polite']")?.getAttribute("role")).toBe(
      "status",
    );
  });

  it("se puede cerrar", async () => {
    const { backend, runtime, user } = await mountApp({ path: "/" });
    const agenda = await unwrap(
      runtime.api.GET("/agenda", { params: { query: { day: todayMx() } } }),
    );
    const c = agenda.items.find((x) => x.patient.alias === "Luis Peña");
    await screen.findByText("En vivo");
    await act(async () => backend.verifyCharge(c?.id ?? ""));
    await user.click(
      await screen.findByRole("button", {
        name: "Cerrar aviso de Luis Peña",
      }),
    );
    expect(screen.queryByRole("region", { name: "¡Ya cayó!" })).toBeNull();
  });

  it("si no se puede leer el día, avisa igual sin el conteo", async () => {
    const { backend, runtime } = await mountApp({
      path: "/chat",
      intercept: (req) =>
        new URL(req.url).pathname === "/v1/agenda"
          ? new Response("{}", { status: 500 })
          : undefined,
    });
    const charges = await unwrap(
      runtime.api.GET("/charges", { params: { query: { limit: 5 } } }),
    );
    const target = charges.items[0];
    await screen.findByText("En vivo");
    await act(async () => backend.verifyCharge(target?.id ?? ""));
    const notice = await screen.findByRole("region", { name: "¡Ya cayó!" });
    expect(within(notice).queryByText(/Van /)).toBeNull();
  });
});
