import { describe, expect, it } from "vitest";
import {
  type AccountSignals,
  cardMode,
  chargesInfo,
  chatShortcuts,
  DEFAULT_PREFS,
  firstSteps,
  parsePrefs,
} from "./firstSteps";

const UNKNOWN: AccountSignals = {
  pending: null,
  clients: null,
  charges: null,
  calendar: null,
  bank: null,
  clientChannel: null,
};

const NEW: AccountSignals = {
  pending: 0,
  clients: { count: 0, firstName: null },
  charges: chargesInfo([]),
  calendar: false,
  bank: "activa",
  clientChannel: "window",
};

describe("primeros pasos (mismo modelo que la app)", () => {
  it("el paso de WhatsApp solo existe con clientChannel window", () => {
    const ids = (s: AccountSignals) => firstSteps(s).steps.map((x) => x.id);
    expect(ids(NEW)).toEqual([
      "cuenta",
      "cliente",
      "cita",
      "whatsapp",
      "calendario",
    ]);
    expect(ids({ ...NEW, clientChannel: "template" })).not.toContain(
      "whatsapp",
    );
    expect(ids({ ...NEW, clientChannel: null })).not.toContain("whatsapp");
  });

  it("sigue el primer obligatorio pendiente; el banco en revisión espera", () => {
    const list = firstSteps({ ...NEW, bank: "pendiente" });
    expect(list.steps[0]?.state).toBe("waiting");
    expect(list.next?.id).toBe("cliente");
    expect(list.done).toBe(0);
    expect(list.total).toBe(4);
  });

  it("WhatsApp cuenta como hecho cuando un paciente ya contestó", () => {
    const answered = chargesInfo([
      { status: "pending", approvedAt: "2026-12-15T10:00:00Z" } as never,
    ]);
    const list = firstSteps({
      ...NEW,
      clients: { count: 1, firstName: "Ana" },
      charges: answered,
    });
    expect(list.complete).toBe(true);
    expect(cardMode(list, DEFAULT_PREFS)).toBe("hidden");
  });

  it("no se asoma mientras no se sabe todo; se pliega y se cierra", () => {
    expect(cardMode(firstSteps(UNKNOWN), DEFAULT_PREFS)).toBe("hidden");
    const list = firstSteps(NEW);
    expect(cardMode(list, DEFAULT_PREFS)).toBe("open");
    expect(cardMode(list, { dismissed: false, collapsed: true })).toBe(
      "collapsed",
    );
    expect(cardMode(list, { dismissed: true, collapsed: false })).toBe(
      "hidden",
    );
    expect(parsePrefs("{raro")).toEqual(DEFAULT_PREFS);
  });

  it("la cita deja escrito el mensaje con el nombre del primer paciente", () => {
    const list = firstSteps({
      ...NEW,
      clients: { count: 1, firstName: "Ana" },
    });
    expect(list.next?.id).toBe("cita");
    expect(list.next?.action).toEqual({
      draft: "Agenda a Ana mañana a las 10 y mándale su cobro",
    });
  });
});

describe("ideas del chat según la cuenta", () => {
  it("por aprobar primero; el calendario nunca va primero", () => {
    const s = chatShortcuts({
      ...NEW,
      pending: 2,
      clients: { count: 1, firstName: "Ana" },
    });
    expect(s.map((x) => x.label)).toEqual([
      "Revisar lo pendiente · 2",
      "Agenda tu primera cita",
      "Conectar mi calendario",
    ]);
    expect(chatShortcuts({ ...UNKNOWN, calendar: false })).toEqual([]);
  });

  it("sin nada urgente, «Mi agenda de hoy»", () => {
    const s = chatShortcuts({
      ...NEW,
      calendar: true,
      clients: { count: 1, firstName: "Ana" },
      charges: { any: true, approved: true, unpaid: 0, answered: true },
    });
    expect(s).toEqual([
      { id: "agenda", label: "Mi agenda de hoy", href: "/agenda" },
    ]);
  });
});
