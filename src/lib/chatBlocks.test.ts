import { describe, expect, it } from "vitest";
import { chatBlock, proposalText } from "./chatBlocks";

const team = (text: string, over: object = {}) =>
  chatBlock({ role: "asistente", text, ...over });

describe("bloques del chat", () => {
  it("la plática del equipo y lo que escribe ella siguen en burbuja", () => {
    expect(team("Hoy tienes 12 citas.")).toEqual({
      kind: "bubble",
      text: "Hoy tienes 12 citas.",
    });
    expect(chatBlock({ role: "operadora", text: "📅 agéndala" })).toEqual({
      kind: "bubble",
      text: "📅 agéndala",
    });
  });

  it("la cita agendada es un bloque de La Agenda, sin repetir su nombre", () => {
    expect(
      team(
        "📅 La Agenda: el pago de Juan confirmó su cita del jue 17 de dic, 10:00. Ya está en tu calendario.",
        { agent: "agenda" },
      ),
    ).toEqual({
      kind: "event",
      agent: "agenda",
      title:
        "El pago de Juan confirmó su cita del jue 17 de dic, 10:00. Ya está en tu calendario.",
      detail: [],
    });
  });

  it("la cita sin confirmar es un bloque de El Recordatorio con su pregunta aparte", () => {
    expect(
      team(
        "⏰ Valeria Ruiz no ha confirmado su cita de hoy a las 17:00. Le mandé un recordatorio.\n¿Liberas el espacio o la dejas así? Respóndeme «libera el espacio» o «déjala así».",
        { agent: "recordatorio" },
      ),
    ).toEqual({
      kind: "event",
      agent: "recordatorio",
      title:
        "Valeria Ruiz no ha confirmado su cita de hoy a las 17:00. Le mandé un recordatorio.",
      detail: [
        "¿Liberas el espacio o la dejas así? Respóndeme «libera el espacio» o «déjala así».",
      ],
    });
  });

  it("los mensajes de antes, sin firma del servidor, se reconocen por su emoji", () => {
    expect(team("⏰ Ana no ha confirmado su cita.")).toMatchObject({
      kind: "event",
      agent: "recordatorio",
      title: "Ana no ha confirmado su cita.",
    });
    expect(team("📅 La Agenda: ya está en tu calendario.")).toMatchObject({
      kind: "event",
      agent: "agenda",
      title: "Ya está en tu calendario.",
    });
  });

  it("«¡Ya cayó!» es un bloque de El Banco con el texto completo", () => {
    expect(team("¡Ya cayó! Ana López pagó $550.")).toEqual({
      kind: "event",
      agent: "banco",
      title: "¡Ya cayó! Ana López pagó $550.",
      detail: [],
    });
  });

  it("un mensaje con plan nunca es bloque: lleva su tarjeta debajo", () => {
    expect(
      team("📅 Te propongo mover la cita.\n1️⃣ 📅 Mover a Ana", {
        planId: "p1",
      }),
    ).toEqual({ kind: "bubble", text: "📅 Te propongo mover la cita." });
  });

  it("una firma que este cliente no trata como aviso queda en burbuja", () => {
    expect(team("Guardé el dato.", { agent: "memoria" }).kind).toBe("bubble");
    expect(team("⏰ texto", { agent: "encorto" }).kind).toBe("bubble");
  });
});

describe("texto de una propuesta", () => {
  it("quita la lista de pasos y la pregunta; deja la frase", () => {
    expect(
      proposalText(
        "Encontré a Cita Juan. Te preparo su cita mañana a las 10:00.\n1️⃣ 💸 $150.00 a Cita Juan · anticipo $30.00\n2️⃣ ⏰ Recordarle\n👉 ¿Lo hago? Responde Sí o No",
      ),
    ).toBe("Encontré a Cita Juan. Te preparo su cita mañana a las 10:00.");
  });

  it("también cuando la lista viene pegada a la frase", () => {
    expect(
      proposalText(
        "Al aprobar le llega la invitación por WhatsApp. 1️⃣ 💸 $150.00 a Cita Juan · Cita",
      ),
    ).toBe("Al aprobar le llega la invitación por WhatsApp.");
  });

  it("si solo había lista, deja el mensaje completo", () => {
    expect(proposalText("1️⃣ 💸 $150.00 a Cita Juan")).toBe(
      "1️⃣ 💸 $150.00 a Cita Juan",
    );
  });

  it("no toca un texto sin lista", () => {
    expect(proposalText("Listo, te aviso cuando caiga.")).toBe(
      "Listo, te aviso cuando caiga.",
    );
  });
});
