import { act, cleanup, screen, waitFor, within } from "@testing-library/react";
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
    const rail = await screen.findByRole("navigation", { name: "Secciones" });
    await screen.findByText("En vivo");
    await act(async () => backend.patientAlert(luis.id, "patient_message"));
    // El contador vive en el Feed, donde cae todo.
    const feedLink = await within(rail).findByRole("link", { name: /^Feed/ });
    expect(await within(feedLink).findByText("1 sin leer")).toBeTruthy();

    await user.click(feedLink);
    const feed = await screen.findByRole("list", { name: "Lo que ha caído" });
    expect(
      (
        await within(feed).findByRole("link", { name: "Luis Peña te escribió" })
      ).getAttribute("href"),
    ).toBe(`/cobros/${luis.id}`);
    await waitFor(() =>
      expect(within(feedLink).queryByText(/sin leer/)).toBeNull(),
    );

    // El detalle con «Escribirle» sigue en Avisos.
    await user.click(within(rail).getByRole("link", { name: /^Más/ }));
    await user.click(await screen.findByRole("link", { name: /^Avisos/ }));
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

describe("Avisos: cita sin confirmar (D30)", () => {
  it("dice qué pasa, abre el cobro y deja un borrador en el chat sin mandar nada", async () => {
    const { user, backend, runtime, seen } = await mountApp({
      path: "/avisos",
    });
    const luis = await chargeOf(runtime, "Luis Peña");
    await screen.findByRole("heading", { name: "Avisos" });
    await act(async () =>
      backend.patientAlert(luis.id, "appointment_unconfirmed", undefined, {
        alias: "Ana Pérez",
        appointmentAt: "2026-12-14T23:00:00.000Z",
      }),
    );
    const list = await screen.findByRole("list", {
      name: "Avisos de esta sesión",
    });
    expect(await within(list).findByText("Cita sin confirmar")).toBeTruthy();
    expect(
      within(list).getByText(
        "Ana Pérez no ha confirmado su cita de las 17:00.",
      ),
    ).toBeTruthy();
    expect(
      within(list)
        .getByRole("link", { name: "Ver la cita" })
        .getAttribute("href"),
    ).toBe(`/cobros/${luis.id}`);
    for (const label of ["Recuérdale", "Liberar el espacio", "Dejarla así"])
      expect(within(list).getByRole("link", { name: label })).toBeTruthy();

    await user.click(
      within(list).getByRole("link", { name: "Liberar el espacio" }),
    );
    const box = (await screen.findByRole("textbox")) as HTMLTextAreaElement;
    expect(box.value).toBe("libera el espacio");
    // Un borrador: no se mandó ningún mensaje.
    expect(
      seen.some((r) => r.method === "POST" && r.path === "/v1/chat/messages"),
    ).toBe(false);
  });

  it("cae en el Feed como pendiente y con la hora tomada del cobro si el aviso no la trae", async () => {
    const { user, backend, runtime } = await mountApp({ path: "/feed" });
    const luis = await chargeOf(runtime, "Luis Peña");
    await screen.findByRole("list", { name: "Lo que ha caído" });
    await act(async () =>
      backend.patientAlert(luis.id, "appointment_unconfirmed"),
    );
    const feed = await screen.findByRole("list", { name: "Lo que ha caído" });
    expect(await within(feed).findByText("Cita sin confirmar")).toBeTruthy();
    expect(
      within(feed).getByText(/Luis Peña no ha confirmado su cita de las 13:00/),
    ).toBeTruthy();
    void user;
  });
});
