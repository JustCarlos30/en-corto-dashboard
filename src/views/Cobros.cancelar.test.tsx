// «Cancelar cobro» en el detalle (D24): aparece en cualquier cobro sin pagar,
// también rechazado o vencido, y el motivo del 409 se muestra tal cual.
import { cleanup, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { Charge } from "../api/types";
import { canCancel } from "../components/ui";
import { mountApp, resetApp } from "../test/harness";

afterEach(() => {
  cleanup();
  resetApp();
});

const charge = (status: Charge["status"]): Charge => ({
  id: "cob_prueba",
  patient: { id: null, alias: "Paciente Prueba", phoneLast4: "0000" },
  amountMinor: 50_000,
  totalMinor: 50_000,
  concept: "Consulta",
  appointmentAt: "2026-12-20T16:00:00Z",
  status,
  attendance: "scheduled",
  payMethod: "push",
  createdAt: "2026-12-14T16:00:00Z",
  expiresAt: "2026-12-15T16:00:00Z",
});

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

describe("cancelar un cobro", () => {
  it("se puede en draft, offered, pending, unknown, rejected y expired", () => {
    for (const s of [
      "draft",
      "offered",
      "pending",
      "unknown",
      "rejected",
      "expired",
    ] as const)
      expect(canCancel(s)).toBe(true);
    for (const s of ["verified", "cancelled", "sending"] as const)
      expect(canCancel(s)).toBe(false);
  });

  it("en un cobro vencido avisa que el CoDi no se retira y muestra el 409", async () => {
    const { user } = await mountApp({
      path: "/cobros/cob_prueba",
      intercept: (req) => {
        const path = new URL(req.url).pathname;
        if (path === "/v1/charges/cob_prueba")
          return json(200, charge("expired"));
        if (path === "/v1/charges/cob_prueba/cancel")
          return json(409, {
            error: {
              code: "conflict",
              message: "Ese cobro ya se pagó; no se puede cancelar.",
            },
          });
        return undefined;
      },
    });
    await user.click(
      await screen.findByRole("button", { name: "Cancelar cobro" }),
    );
    expect(
      screen.getByText(/El cobro CoDi que ya le llegó no se puede retirar/),
    ).toBeTruthy();
    await user.click(
      screen.getByRole("button", { name: "Sí, cancelar cobro" }),
    );
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Ese cobro ya se pagó; no se puede cancelar.",
    );
  });
});
