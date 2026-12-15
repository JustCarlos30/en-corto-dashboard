import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { unwrap } from "../api/client";
import { formatDate, shiftDay, todayMx } from "../lib/format";
import { mountApp, resetApp } from "../test/harness";
import { daySummary } from "./Hoy";

afterEach(() => {
  cleanup();
  resetApp();
});

/** «Van X de Y»: los números van en <strong>, así que se lee el texto completo. */
const tally = async () => (await screen.findByText(/Van/)).textContent;
const tallyIs = (text: string) =>
  waitFor(async () => expect(await tally()).toBe(text));

const agendaDays = (seen: Array<{ path: string; query: URLSearchParams }>) =>
  seen.filter((r) => r.path === "/v1/agenda").map((r) => r.query.get("day"));

describe("Hoy: navegación de días", () => {
  it("arranca en hoy, con «Hoy» deshabilitado y el atajo a «Nuevo»", async () => {
    const { seen } = await mountApp();
    await tallyIs("Van 7 de 12");
    expect(agendaDays(seen)).toEqual([todayMx()]);
    expect(
      (screen.getByRole("button", { name: "Hoy" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(
      screen.getAllByRole("link", { name: "Nuevo" }).length,
    ).toBeGreaterThanOrEqual(2);
  });

  it("día anterior y siguiente piden ese día y recalculan el conteo", async () => {
    const { seen, runtime, user } = await mountApp();
    await tallyIs("Van 7 de 12");

    await user.click(screen.getByRole("button", { name: "Día anterior" }));
    const yesterday = shiftDay(todayMx(), -1);
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: formatDate(yesterday),
      }),
    ).toBeTruthy();
    const past = await unwrap(
      runtime.api.GET("/agenda", { params: { query: { day: yesterday } } }),
    );
    const expected = daySummary(past.items);
    await tallyIs(`Van ${expected.paid} de ${expected.total}`);
    expect(agendaDays(seen)).toContain(yesterday);
    expect(
      (screen.getByRole("button", { name: "Hoy" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false);

    await user.click(screen.getByRole("button", { name: "Día siguiente" }));
    await user.click(screen.getByRole("button", { name: "Día siguiente" }));
    expect(await screen.findByText("No hay citas ese día.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Nueva cita" })).toBeTruthy();
  });

  it("«Hoy» regresa al día de hoy", async () => {
    const { user } = await mountApp();
    await tallyIs("Van 7 de 12");
    await user.click(screen.getByRole("button", { name: "Día anterior" }));
    await screen.findByRole("heading", {
      level: 1,
      name: formatDate(shiftDay(todayMx(), -1)),
    });
    await user.click(screen.getByRole("button", { name: "Hoy" }));
    await tallyIs("Van 7 de 12");
    expect(screen.getByRole("heading", { level: 1, name: "Hoy" })).toBeTruthy();
  });

  it("el selector de fecha salta a ese día", async () => {
    const { seen } = await mountApp();
    await tallyIs("Van 7 de 12");
    const target = shiftDay(todayMx(), 3);
    fireEvent.change(screen.getByLabelText("Ir a un día"), {
      target: { value: target },
    });
    expect(await screen.findByText("No hay citas ese día.")).toBeTruthy();
    expect(agendaDays(seen)).toContain(target);
  });

  it("los eventos en vivo recargan el día elegido, no hoy", async () => {
    const { seen, backend, user } = await mountApp();
    await tallyIs("Van 7 de 12");
    await user.click(screen.getByRole("button", { name: "Día anterior" }));
    const yesterday = shiftDay(todayMx(), -1);
    await screen.findByRole("heading", {
      level: 1,
      name: formatDate(yesterday),
    });
    const before = agendaDays(seen).length;
    backend.publish("charge.updated", {
      chargeId: "cob_1",
      status: "verified",
    });
    await screen.findByRole("heading", {
      level: 1,
      name: formatDate(yesterday),
    });
    await new Promise((r) => setTimeout(r, 50));
    const after = agendaDays(seen).slice(before);
    expect(after.length).toBeGreaterThan(0);
    expect(after.every((d) => d === yesterday)).toBe(true);
  });
});
