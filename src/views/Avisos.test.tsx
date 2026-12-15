import { act, cleanup, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { unwrap } from "../api/client";
import { todayMx } from "../lib/format";
import { mountApp, resetApp } from "../test/harness";

afterEach(() => {
  cleanup();
  resetApp();
});

async function chargeOf(
  runtime: Awaited<ReturnType<typeof mountApp>>["runtime"],
  alias: string,
) {
  const agenda = await unwrap(
    runtime.api.GET("/agenda", { params: { query: { day: todayMx() } } }),
  );
  const found = agenda.items.find((c) => c.patient.alias === alias);
  if (!found) throw new Error(`sin cita de ${alias}`);
  return found;
}

describe("Avisos de pacientes", () => {
  it("cuenta lo no leído en el menú y lo muestra con nombre humano", async () => {
    const { user, backend, runtime } = await mountApp({ path: "/" });
    const luis = await chargeOf(runtime, "Luis Peña");
    await screen.findByRole("link", { name: "Avisos" });
    await screen.findByText("En vivo");
    await act(async () => backend.patientAlert(luis.id, "patient_message"));
    const nav = await screen.findByRole("link", { name: /Avisos/ });
    expect(await within(nav).findByText("1 sin leer")).toBeTruthy();

    await user.click(nav);
    const list = await screen.findByRole("list", {
      name: "Avisos de esta sesión",
    });
    expect(await within(list).findByText("Luis Peña te escribió")).toBeTruthy();
    expect(
      within(list)
        .getByRole("link", { name: "Ver la cita" })
        .getAttribute("href"),
    ).toBe(`/cobros/${luis.id}`);
    expect(
      within(list)
        .getByRole("link", { name: "Escribirle" })
        .getAttribute("href"),
    ).toBe(`/nuevo?tipo=mensaje&paciente=${luis.patient.id}`);
    // Ya se vio: el contador se apaga.
    expect(
      within(screen.getByRole("link", { name: /Avisos/ })).queryByText(
        /sin leer/,
      ),
    ).toBeNull();
  });

  it("un cambio de cita con plan lleva al plan; sin plan, a escribirle", async () => {
    const { user, backend, runtime } = await mountApp({ path: "/avisos" });
    const sofia = await chargeOf(runtime, "Sofía Herrera");
    await screen.findByText("En vivo");
    await act(async () => {
      backend.patientAlert(sofia.id, "move_requested", "plan_2");
      backend.patientAlert(sofia.id, "move_requested");
    });
    const items = await screen.findAllByText(
      "Sofía Herrera quiere cambiar su cita",
    );
    expect(items).toHaveLength(2);
    const links = screen.getAllByRole("link", {
      name: /Ver el plan|Ver la cita/,
    });
    expect(links.map((l) => l.getAttribute("href"))).toEqual(
      expect.arrayContaining(["/planes", `/cobros/${sofia.id}`]),
    );
    await user.click(
      screen.getAllByRole("button", { name: /Quitar aviso/ })[0] as HTMLElement,
    );
    expect(
      screen.getAllByText("Sofía Herrera quiere cambiar su cita"),
    ).toHaveLength(1);
  });

  it("ignora los tipos que no conoce", async () => {
    const { backend, runtime } = await mountApp({ path: "/avisos" });
    const luis = await chargeOf(runtime, "Luis Peña");
    await screen.findByText(/Todavía no ha pasado nada/);
    await act(async () =>
      backend.publish("patient.alert", {
        chargeId: luis.id,
        kind: "algo_nuevo",
      } as never),
    );
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.getByText(/Todavía no ha pasado nada/)).toBeTruthy();
  });

  it("el estado vacío dice que no hay historial guardado", async () => {
    await mountApp({ path: "/avisos" });
    expect(await screen.findByText(/Estos avisos no se guardan/)).toBeTruthy();
  });

  it("reconstruye por REST lo que sigue pendiente: el pedido de cambio de cita", async () => {
    await mountApp({ path: "/avisos" });
    const pending = await screen.findByRole("list", {
      name: "Pendiente ahora",
    });
    expect(
      within(pending).getByText("Un paciente pidió cambiar su cita"),
    ).toBeTruthy();
    expect(
      within(pending)
        .getByRole("link", { name: "Ver el plan" })
        .getAttribute("href"),
    ).toBe("/planes");
  });

  it("un cobro enviado no se presenta como pagado", async () => {
    const { backend, runtime } = await mountApp({ path: "/avisos" });
    const luis = await chargeOf(runtime, "Luis Peña");
    await screen.findByText("En vivo");
    await act(async () => backend.patientAlert(luis.id, "payment_sent"));
    expect(await screen.findByText("Cobro enviado")).toBeTruthy();
    expect(
      await screen.findByText(/Cuenta como pagado cuando el banco lo confirme/),
    ).toBeTruthy();
  });
});
