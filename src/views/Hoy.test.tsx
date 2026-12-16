import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { unwrap } from "../api/client";
import { formatDate, shiftDay, todayMx } from "../lib/format";
import { weekDays } from "../lib/week";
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
  it("arranca en hoy, con «Hoy» deshabilitado y un solo «Nuevo»", async () => {
    const { seen } = await mountApp({ path: "/agenda" });
    await tallyIs("Van 11 de 12");
    // El día elegido (hoy) y la tira de la semana: 7 días desde hoy.
    await waitFor(() =>
      expect(new Set(agendaDays(seen))).toEqual(new Set(weekDays(todayMx()))),
    );
    expect(
      (screen.getByRole("button", { name: "Hoy" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(screen.getAllByRole("link", { name: "Nuevo" })).toHaveLength(1);
  });

  it("día anterior y siguiente piden ese día y recalculan el conteo", async () => {
    const { seen, runtime, user } = await mountApp({ path: "/agenda" });
    await tallyIs("Van 11 de 12");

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
    const { user } = await mountApp({ path: "/agenda" });
    await tallyIs("Van 11 de 12");
    await user.click(screen.getByRole("button", { name: "Día anterior" }));
    await screen.findByRole("heading", {
      level: 1,
      name: formatDate(shiftDay(todayMx(), -1)),
    });
    await user.click(screen.getByRole("button", { name: "Hoy" }));
    await tallyIs("Van 11 de 12");
    expect(screen.getByRole("heading", { level: 1, name: "Hoy" })).toBeTruthy();
  });

  it("el selector de fecha salta a ese día", async () => {
    const { seen } = await mountApp({ path: "/agenda" });
    await tallyIs("Van 11 de 12");
    const target = shiftDay(todayMx(), 3);
    fireEvent.change(screen.getByLabelText("Ir a un día"), {
      target: { value: target },
    });
    expect(await screen.findByText("No hay citas ese día.")).toBeTruthy();
    expect(agendaDays(seen)).toContain(target);
  });

  it("los eventos en vivo recargan el día elegido, no hoy", async () => {
    const { seen, backend, user } = await mountApp({ path: "/agenda" });
    await tallyIs("Van 11 de 12");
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
    // Se recarga el día elegido; hoy solo como un día más de la tira semanal.
    expect(after).toContain(yesterday);
    const times = (day: string) => after.filter((d) => d === day).length;
    expect(times(todayMx())).toBe(times(shiftDay(todayMx(), 1)));
  });
});

describe("Hoy: varios planes por aprobar", () => {
  it("cuenta los planes y dice cuál es un pedido de un paciente", async () => {
    await mountApp({ path: "/agenda" });
    const link = await screen.findByRole("link", {
      name: /2 planes por aprobar/,
    });
    expect(link.textContent).toMatch(/uno es un pedido de un paciente/);
    expect(link.getAttribute("href")).toBe("/planes");
  });
});

describe("Hoy: servicio no disponible", () => {
  it("un 503 se muestra tranquilo, con reintento, no como un error genérico", async () => {
    let calls = 0;
    const { user } = await mountApp({
      path: "/agenda",
      intercept: (req) => {
        if (new URL(req.url).pathname === "/v1/agenda") {
          calls += 1;
          if (calls === 1)
            return new Response(
              JSON.stringify({ error: { code: "unavailable", message: "x" } }),
              {
                status: 503,
                headers: {
                  "content-type": "application/json",
                  "retry-after": "60",
                },
              },
            );
        }
        return undefined;
      },
    });
    expect(await screen.findByText("No disponible por ahora")).toBeTruthy();
    expect(screen.getByText(/Prueba de nuevo en 1 min/)).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Reintentar" }));
    await tallyIs("Van 11 de 12");
  });
});
