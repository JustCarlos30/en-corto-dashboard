import { cleanup, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { mountApp, resetApp } from "../test/harness";

afterEach(() => {
  cleanup();
  resetApp();
});

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

describe("varios planes por aprobar", () => {
  it("muestra el del asistente y el pedido del paciente, claramente distintos", async () => {
    await mountApp({ path: "/planes" });
    const own = (
      await screen.findByRole("heading", { name: "Tu equipo propone" })
    ).closest("article") as HTMLElement;
    const patient = (
      await screen.findByRole("heading", {
        name: "Un paciente pide cambiar su cita",
      })
    ).closest("article") as HTMLElement;
    expect(
      within(patient).getByText(/Lo pidió tu paciente por WhatsApp/),
    ).toBeTruthy();
    expect(
      within(patient).getByText(/Ricardo Ibarra pide mover su cita/),
    ).toBeTruthy();
    expect(within(own).queryByText(/Lo pidió el paciente/)).toBeNull();
  });

  it("cada paso dice quién lo propone", async () => {
    await mountApp({ path: "/planes" });
    const own = (
      await screen.findByRole("heading", { name: "Tu equipo propone" })
    ).closest("article") as HTMLElement;
    const who = Array.from(own.querySelectorAll(".proc-who")).map(
      (t) => t.textContent,
    );
    // Paso 1 recordatorio y paso 2 cobro; las dudas las firma Quién es quién.
    expect(who).toEqual(["El Recordatorio", "En Corto"]);
    expect(own.querySelector(".agent-tag")?.textContent).toBe("Quién es quién");
    const patient = (
      await screen.findByRole("heading", {
        name: "Un paciente pide cambiar su cita",
      })
    ).closest("article") as HTMLElement;
    expect(patient.querySelector(".proc-who")?.textContent).toBe("La Agenda");
  });

  it("aprobar uno no toca al otro", async () => {
    const { user } = await mountApp({ path: "/planes" });
    const patient = (
      await screen.findByRole("heading", {
        name: "Un paciente pide cambiar su cita",
      })
    ).closest("article") as HTMLElement;
    await user.click(
      within(patient).getByRole("button", { name: "Aprobar todo" }),
    );
    expect(await screen.findByText("Plan aprobado")).toBeTruthy();
    expect(
      await screen.findByRole("heading", { name: "Tu equipo propone" }),
    ).toBeTruthy();
    expect(
      screen.queryByRole("heading", {
        name: "Un paciente pide cambiar su cita",
      }),
    ).toBeNull();
  });

  it("un 409 dice que ya no se puede decidir y recarga la lista", async () => {
    let approvals = 0;
    const { user, backend } = await mountApp({
      path: "/planes",
      intercept: (req) => {
        if (new URL(req.url).pathname === "/v1/plans/plan_1/approve") {
          approvals += 1;
          return json(409, {
            error: { code: "conflict", message: "Ese plan venció." },
          });
        }
        return undefined;
      },
    });
    const own = (
      await screen.findByRole("heading", { name: "Tu equipo propone" })
    ).closest("article") as HTMLElement;
    await user.click(within(own).getByRole("button", { name: "Aprobar todo" }));
    expect(
      await within(own).findByText(
        /ya no se puede decidir: venció, ya se decidió o lo reemplazó/,
      ),
    ).toBeTruthy();
    expect(approvals).toBe(1);
    expect(backend).toBeTruthy();
  });
});

describe("resultados de los pasos", () => {
  it("resalta el aviso de que no se le avisó al paciente y el paso fallido", async () => {
    const done = {
      id: "plan_1",
      status: "done",
      source: "app",
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      steps: [
        {
          n: 1,
          kind: "move",
          summary: "Mover la cita de *Luis Peña*.",
          state: "done",
          result:
            "Moví la cita. ⚠️ No le avisé a *Luis Peña*: su ventana de 24 h está cerrada. Avísale tú del nuevo horario.",
        },
        {
          n: 2,
          kind: "move",
          summary: "Mover la cita de *Ana López*.",
          state: "failed",
          result: "⚠️ No moví la cita: esa cita está cancelada.",
        },
        {
          n: 3,
          kind: "message",
          summary: "Mensaje a *Marta*: «Hola»",
          state: "failed",
          result: "⚠️ No le escribí a *Marta*: la ventana de 24 h ya se cerró.",
        },
      ],
    };
    const { user } = await mountApp({
      path: "/planes",
      intercept: (req) =>
        new URL(req.url).pathname === "/v1/plans/plan_1/approve"
          ? json(200, { plan: done })
          : undefined,
    });
    const own = (
      await screen.findByRole("heading", { name: "Tu equipo propone" })
    ).closest("article") as HTMLElement;
    await user.click(within(own).getByRole("button", { name: "Aprobar todo" }));
    const result = await screen.findByText("Plan aprobado");
    const box = result.closest(".result") as HTMLElement;
    expect(within(box).getByText(/No le avisé a Luis Peña/)).toBeTruthy();
    expect(
      within(box).getByText(/⚠️ No moví la cita: esa cita está cancelada/),
    ).toBeTruthy();
    expect(within(box).getByText(/No le escribí a Marta/)).toBeTruthy();
  });
});
