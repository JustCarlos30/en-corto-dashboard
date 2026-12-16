import { describe, expect, it } from "vitest";
import type { Payment, Plan } from "../api/types";
import {
  doneByAgent,
  historyFor,
  plainText,
  TEAM_ORDER,
  teamActivity,
  teamHistory,
  teamStatusLine,
} from "./team";

const NOW = Date.parse("2026-12-15T18:00:00Z");

function plan(over: Partial<Plan> & Pick<Plan, "id">): Plan {
  return {
    status: "pending",
    source: "assistant",
    createdAt: "2026-12-15T17:00:00Z",
    expiresAt: "2026-12-15T20:00:00Z",
    steps: [],
    ...over,
  };
}

const remind = plan({
  id: "p1",
  steps: [
    { n: 1, kind: "remind", summary: "Recordarle a *Luis*", state: "pending" },
    { n: 2, kind: "charge", summary: "💸 Cobrar a Ana", state: "pending" },
  ],
});

describe("el equipo arriba del chat", () => {
  it("En Corto va al centro y nadie trabaja sin planes ni respuesta", () => {
    expect(TEAM_ORDER[2]).toBe("encorto");
    const team = teamActivity([], false, NOW);
    expect(team.every((a) => a.activity === "en-espera")).toBe(true);
    expect(teamStatusLine(team)).toBe(
      "Tu equipo está listo · ver lo que ha hecho",
    );
  });

  it("cada agente con pasos por aprobar propone; los vencidos no cuentan", () => {
    const expired = plan({
      id: "p0",
      expiresAt: "2026-12-15T17:30:00Z",
      steps: [{ n: 1, kind: "move", summary: "Mover", state: "pending" }],
    });
    const team = teamActivity([remind, expired], false, NOW);
    const by = Object.fromEntries(team.map((a) => [a.id, a]));
    expect(by.recordatorio).toMatchObject({ activity: "propone", pending: 1 });
    expect(by.encorto).toMatchObject({ activity: "propone", pending: 1 });
    expect(by.agenda?.activity).toBe("en-espera");
    expect(teamStatusLine(team)).toBe(
      "El Recordatorio y En Corto proponen 2 cosas · por aprobar",
    );
  });

  it("mientras espera respuesta, En Corto está escribiendo", () => {
    const team = teamActivity([remind], true, NOW);
    expect(team.find((a) => a.id === "encorto")?.activity).toBe("escribiendo");
    expect(teamStatusLine(team)).toBe("En Corto está escribiendo…");
  });
});

describe("lo que ha hecho tu equipo", () => {
  const done = plan({
    id: "p2",
    status: "done",
    createdAt: "2026-12-14T10:00:00Z",
    steps: [
      {
        n: 1,
        kind: "remind",
        summary: "Recordar",
        state: "done",
        result: "Mandado",
      },
      { n: 2, kind: "chargeNew", summary: "Cobro", state: "done" },
      { n: 3, kind: "remember", summary: "Guardar", state: "failed" },
    ],
  });
  const rejected = plan({
    id: "p3",
    status: "rejected",
    createdAt: "2026-12-13T10:00:00Z",
    steps: [{ n: 1, kind: "move", summary: "Mover cita", state: "pending" }],
  });
  const paid: Payment = {
    chargeId: "c1",
    alias: "Ana López",
    amountMinor: 55000,
    verifiedAt: "2026-12-15T17:30:00Z",
  };

  it("junta planes y pagos, lo más reciente primero, firmado por agente", () => {
    const h = teamHistory([rejected, done, remind], [paid]);
    expect(h.map((e) => e.key)).toEqual([
      "pay-c1",
      "plan-p1",
      "plan-p2",
      "plan-p3",
    ]);
    expect(h[0]?.title).toBe("¡Ya cayó!");
    expect(h[0]?.tasks[0]).toMatchObject({ agent: "banco", status: "done" });
    const p2 = h[2]?.tasks ?? [];
    expect(p2.map((t) => [t.agent, t.status, t.label])).toEqual([
      ["recordatorio", "done", "Hecho"],
      ["encorto", "done", "Mandado, esperando al banco"],
      ["memoria", "failed", "Falló"],
    ]);
    expect(h[3]?.tasks[0]).toMatchObject({
      agent: "agenda",
      status: "rejected",
      label: "Rechazado",
    });
    expect(h[1]?.tasks[0]?.label).toBe("Por aprobar");
  });

  it("cuenta lo hecho por agente y filtra por uno", () => {
    const h = teamHistory([done, remind], [paid]);
    expect(doneByAgent(h)).toEqual({ banco: 1, recordatorio: 1, encorto: 1 });
    const mine = historyFor(h, "recordatorio");
    expect(mine).toHaveLength(2);
    expect(
      mine.every((e) => e.tasks.every((t) => t.agent === "recordatorio")),
    ).toBe(true);
    expect(historyFor(h, null)).toHaveLength(3);
  });

  it("quita negritas y el emoji del inicio", () => {
    expect(plainText("💸 Cobrar a *Ana*")).toBe("Cobrar a Ana");
  });
});

describe("lo hecho muestra el estado real del cobro (chargeState)", () => {
  const charged = (
    chargeState?: NonNullable<Plan["steps"][number]["chargeState"]>,
  ) =>
    teamHistory(
      [
        plan({
          id: "p9",
          status: "done",
          steps: [
            {
              n: 1,
              kind: "charge",
              summary: "Cobro",
              state: "done",
              chargeState,
            },
          ],
        }),
      ],
      [],
    )[0]?.tasks[0];

  it("pagado: la etiqueta del servidor y cuenta como hecho", () => {
    const t = charged({
      chargeId: "c1",
      status: "paid",
      label: "Pagado, confirmado por el banco",
    });
    expect(t?.label).toBe("Pagado, confirmado por el banco");
    expect(t?.status).toBe("done");
  });

  it("confirmó su asistencia: hecho", () => {
    const t = charged({
      chargeId: "c1",
      status: "confirmed",
      label: "Confirmó su asistencia",
    });
    expect(t?.label).toBe("Confirmó su asistencia");
    expect(t?.status).toBe("done");
  });

  it("cancelado, vencido o no llegó: apagado, no hecho", () => {
    for (const status of ["cancelled", "expired", "missed"] as const) {
      const t = charged({ chargeId: "c1", status, label: "Cancelado" });
      expect(t?.status).toBe("off");
      expect(t?.label).toBe("Cancelado");
    }
  });

  it("sin chargeState sigue «Mandado, esperando al banco»", () => {
    expect(charged()?.label).toBe("Mandado, esperando al banco");
    expect(charged()?.status).toBe("done");
  });
});
