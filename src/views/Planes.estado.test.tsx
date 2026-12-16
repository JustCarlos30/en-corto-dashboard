// El paso de un cobro dice en qué va HOY (chargeState, D37) y se vuelve a leer
// cuando el banco confirma un pago o cambia un cobro.
import { act, cleanup, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { Plan } from "../api/types";
import { mountApp, resetApp } from "../test/harness";

afterEach(() => {
  cleanup();
  resetApp();
});

function approved(paid: boolean): Plan {
  return {
    id: "plan_estado",
    status: "done",
    source: "assistant",
    createdAt: "2026-12-15T23:26:00Z",
    expiresAt: "2026-12-15T23:56:00Z",
    steps: [
      {
        n: 1,
        kind: "charge",
        summary: "Cobrar a Juan $150.00",
        state: "done",
        result: "Le mandé a Juan su cita para apartarla.",
        chargeState: paid
          ? {
              chargeId: "chg_1",
              status: "paid",
              label: "Pagado, confirmado por el banco",
            }
          : {
              chargeId: "chg_1",
              status: "waiting",
              label: "Mandado, esperando al banco",
            },
      },
    ],
  };
}

describe("Por aprobar · Historial: el estado real del cobro", () => {
  for (const type of ["payment.verified", "charge.updated"] as const) {
    it(`vuelve a leer los planes con ${type} y muestra «Pagado»`, async () => {
      let paid = false;
      let reads = 0;
      const { backend, user } = await mountApp({
        path: "/planes",
        intercept: (req) => {
          const url = new URL(req.url);
          if (
            req.method !== "GET" ||
            url.pathname !== "/v1/plans" ||
            url.searchParams.get("status")
          )
            return undefined;
          reads += 1;
          return Response.json({ items: [approved(paid)], nextCursor: null });
        },
      });
      await user.click(
        await screen.findByRole("button", { name: "Historial" }),
      );
      expect(
        await screen.findByText("Mandado, esperando al banco"),
      ).toBeTruthy();
      const before = reads;
      paid = true;
      await act(async () => {
        backend.publish(
          type,
          type === "payment.verified"
            ? {
                chargeId: "chg_1",
                amountMinor: 15000,
                alias: "Juan",
                verifiedAt: "2026-12-15T23:41:00Z",
              }
            : { chargeId: "chg_1", status: "verified" },
        );
      });
      expect(
        await screen.findByText("Pagado, confirmado por el banco"),
      ).toBeTruthy();
      expect(reads).toBeGreaterThan(before);
      expect(screen.queryByText("Mandado, esperando al banco")).toBeNull();
    });
  }

  it("un solo estado a la vista: el texto de cuando se mandó queda plegado, con su registro", async () => {
    const { user } = await mountApp({
      path: "/planes",
      intercept: (req) => {
        const url = new URL(req.url);
        if (
          req.method !== "GET" ||
          url.pathname !== "/v1/plans" ||
          url.searchParams.get("status")
        )
          return undefined;
        return Response.json({ items: [approved(true)], nextCursor: null });
      },
    });
    await user.click(await screen.findByRole("button", { name: "Historial" }));
    expect(
      await screen.findByText("Pagado, confirmado por el banco"),
    ).toBeTruthy();
    const detail = screen
      .getByText("Le mandé a Juan su cita para apartarla.")
      .closest("details");
    expect(detail?.open).toBe(false);
    expect(
      detail
        ?.querySelector("a")
        ?.getAttribute("href")
        ?.endsWith("/cobros/chg_1"),
    ).toBe(true);
  });
});
