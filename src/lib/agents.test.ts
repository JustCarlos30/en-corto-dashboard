import { describe, expect, it } from "vitest";
import type { Plan, PlanStep } from "../api/types";
import {
  AGENT_FOR_CHAT,
  AGENT_FOR_MISSING,
  AGENT_FOR_PAYMENT,
  AGENT_FOR_STEP,
  AGENT_ORDER,
  AGENTS,
  agentForChatMessage,
  agentForStep,
  agentsForPlan,
} from "./agents";

const step = (kind: PlanStep["kind"]): PlanStep => ({
  n: 1,
  kind,
  summary: "x",
  state: "pending",
});

describe("equipo de agentes", () => {
  it("usa los nombres de la landing", () => {
    expect(AGENT_ORDER.map((id) => AGENTS[id].name)).toEqual([
      "En Corto",
      "La Agenda",
      "Quién es quién",
      "Memoria",
      "El Banco",
      "El Recordatorio",
    ]);
  });

  it.each([
    ["charge", "En Corto"],
    ["chargeNew", "En Corto"],
    ["move", "La Agenda"],
    ["event", "La Agenda"],
    ["remind", "El Recordatorio"],
    ["remember", "Memoria"],
    ["patient", "Quién es quién"],
    ["message", "En Corto"],
    ["attendance", "La Agenda"],
  ] as const)("el paso %s lo propone %s", (kind, name) => {
    expect(agentForStep(step(kind)).name).toBe(name);
  });

  it("cubre todos los tipos de paso del contrato", () => {
    expect(Object.keys(AGENT_FOR_STEP).sort()).toEqual(
      [
        "attendance",
        "cancel",
        "charge",
        "chargeNew",
        "event",
        "message",
        "move",
        "patient",
        "remember",
        "remind",
      ].sort(),
    );
  });

  it("firma el pago con El Banco y el chat con En Corto", () => {
    expect(AGENTS[AGENT_FOR_PAYMENT].name).toBe("El Banco");
    expect(AGENTS[AGENT_FOR_CHAT].name).toBe("En Corto");
    expect(AGENTS[AGENT_FOR_MISSING].name).toBe("Quién es quién");
  });

  it("en el chat habla En Corto; un «¡Ya cayó!» lo firma El Banco", () => {
    expect(
      agentForChatMessage({ role: "asistente", text: "Hoy tienes 12 citas." })
        ?.name,
    ).toBe("En Corto");
    expect(
      agentForChatMessage({
        role: "asistente",
        text: "¡Ya cayó! Ana López pagó $550.",
      })?.name,
    ).toBe("El Banco");
    expect(agentForChatMessage({ role: "operadora", text: "Sí" })).toBeNull();
  });

  it("si el servidor dice quién firma el mensaje, firma ese rol (D38)", () => {
    expect(
      agentForChatMessage({
        role: "asistente",
        text: "📅 La Agenda: el pago de Ana confirmó su cita.",
        agent: "agenda",
      })?.name,
    ).toBe("La Agenda");
    expect(
      agentForChatMessage({
        role: "asistente",
        text: "⏰ Ana no ha confirmado su cita de hoy a las 17:00.",
        agent: "recordatorio",
      })?.name,
    ).toBe("El Recordatorio");
    // Un rol que este cliente no conoce: la regla de siempre.
    expect(
      agentForChatMessage({
        role: "asistente",
        text: "Hola.",
        agent: "otro",
      })?.name,
    ).toBe("En Corto");
    // Nunca firma un mensaje de ella.
    expect(
      agentForChatMessage({ role: "operadora", text: "Sí", agent: "agenda" }),
    ).toBeNull();
  });

  it("un tipo de paso desconocido cae en En Corto", () => {
    expect(agentForStep({ kind: "algo-nuevo" as PlanStep["kind"] }).id).toBe(
      "encorto",
    );
  });

  it("lista los roles de un plan sin repetir; las dudas suman a Quién es quién", () => {
    const plan: Pick<Plan, "steps" | "missing"> = {
      steps: [step("remind"), step("charge"), step("remind")],
      missing: [{ query: "Toño", reason: "sin permiso" }],
    };
    expect(agentsForPlan(plan).map((a) => a.id)).toEqual([
      "recordatorio",
      "encorto",
      "quien",
    ]);
  });

  it("El Banco dice que no es inteligencia artificial", () => {
    expect(AGENTS.banco.does).toMatch(/no es inteligencia artificial/i);
  });
});
