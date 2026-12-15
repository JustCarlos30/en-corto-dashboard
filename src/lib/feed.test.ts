import { describe, expect, it } from "vitest";
import type { Charge, Payment, Plan } from "../api/types";
import type { PatientAlert } from "./alerts";
import { buildFeed, filterFeed } from "./feed";

const NOW = Date.parse("2026-12-15T18:00:00Z");
const when = (iso: string) => `[${iso.slice(0, 10)}]`;

function charge(over: Partial<Charge> & Pick<Charge, "id" | "status">): Charge {
  return {
    patient: { id: "pa1", alias: "Luis Peña", phoneLast4: "2885" },
    amountMinor: 55000,
    concept: "Consulta",
    appointmentAt: "2026-12-15T19:00:00Z",
    attendance: "scheduled",
    createdAt: "2026-12-15T09:00:00Z",
    ...over,
  };
}

const payments: Payment[] = [
  {
    chargeId: "c1",
    alias: "Ana López",
    amountMinor: 55000,
    concept: "Consulta",
    verifiedAt: "2026-12-15T17:00:00Z",
  },
];
const charges: Charge[] = [
  charge({ id: "c1", status: "verified" }),
  charge({ id: "c2", status: "pending", approvedAt: "2026-12-15T12:00:00Z" }),
  charge({
    id: "c3",
    status: "expired",
    expiresAt: "2026-12-15T15:00:00Z",
  }),
  charge({ id: "c4", status: "draft" }),
];
const plans: Plan[] = [
  {
    id: "p1",
    status: "pending",
    source: "patient",
    createdAt: "2026-12-15T16:00:00Z",
    expiresAt: "2026-12-15T20:00:00Z",
    steps: [
      { n: 1, kind: "move", summary: "Mover a *Ricardo*", state: "pending" },
    ],
  },
  {
    id: "p0",
    status: "pending",
    source: "patient",
    createdAt: "2026-12-15T10:00:00Z",
    expiresAt: "2026-12-15T11:00:00Z",
    steps: [{ n: 1, kind: "move", summary: "Vencido", state: "pending" }],
  },
  {
    id: "p2",
    status: "done",
    source: "assistant",
    createdAt: "2026-12-15T14:00:00Z",
    expiresAt: "2026-12-15T16:00:00Z",
    steps: [
      {
        n: 1,
        kind: "remind",
        summary: "Recordarle a Luis",
        state: "done",
        result: "Mandado",
      },
    ],
  },
];
const alerts: PatientAlert[] = [
  {
    key: "e1",
    at: "2026-12-15T17:30:00Z",
    chargeId: "c2",
    kind: "patient_message",
    read: false,
  },
];

describe("el Feed", () => {
  const feed = buildFeed({ payments, charges, plans, alerts, now: NOW, when });

  it("junta todo lo que cae, lo más reciente primero", () => {
    expect(feed.map((i) => i.kind)).toEqual([
      "alert",
      "paid",
      "move-request",
      "charge-expired",
      "reminder",
      "charge-sent",
    ]);
  });

  it("el pago confirmado es «¡Ya cayó!» de El Banco; el cobro pagado no se repite", () => {
    const paid = feed.find((i) => i.kind === "paid");
    expect(paid).toMatchObject({
      title: "¡Ya cayó!",
      agent: "banco",
      tone: "ok",
      to: "/cobros/c1",
    });
    expect(paid?.text).toContain("Ana López pagó");
    expect(feed.some((i) => i.id === "charge-c1")).toBe(false);
    expect(feed.some((i) => i.id === "charge-c4")).toBe(false);
  });

  it("un aviso de la sesión dice quién y queda sin ver", () => {
    const alert = feed[0];
    expect(alert?.title).toBe("Luis Peña te escribió");
    expect(alert?.unseen).toBe(true);
  });

  it("el pedido vencido de un paciente no aparece", () => {
    expect(feed.filter((i) => i.kind === "move-request")).toHaveLength(1);
  });

  it("el recordatorio es de El Recordatorio y el vencido lleva su hora", () => {
    expect(feed.find((i) => i.kind === "reminder")).toMatchObject({
      agent: "recordatorio",
      title: "Recordatorio enviado",
    });
    expect(feed.find((i) => i.kind === "charge-expired")?.at).toBe(
      "2026-12-15T15:00:00Z",
    );
  });

  it("filtra por pagos, cobros y pacientes", () => {
    expect(filterFeed(feed, "pagos").map((i) => i.kind)).toEqual(["paid"]);
    expect(filterFeed(feed, "cobros").map((i) => i.kind)).toEqual([
      "charge-expired",
      "reminder",
      "charge-sent",
    ]);
    expect(filterFeed(feed, "pacientes").map((i) => i.kind)).toEqual([
      "alert",
      "move-request",
    ]);
    expect(filterFeed(feed, "todo")).toHaveLength(feed.length);
  });

  it("sin nada, vacío", () => {
    expect(
      buildFeed({
        payments: [],
        charges: [],
        plans: [],
        alerts: [],
        now: NOW,
        when,
      }),
    ).toEqual([]);
  });
});
