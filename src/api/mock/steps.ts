// Lectura de los pasos de POST /plans en el simulador. Refleja lo que hace
// `parseOperation` del backend con los comandos que el dashboard puede armar
// (Cobrar, Cita, Recordar, Asistencia, Evento, Paciente, Mover, Mensaje,
// Cancelar); cualquier otra cosa
// se rechaza igual que allá: «formato inválido o paso no permitido».

import { depositFor } from "../../lib/deposit";

export interface DraftEntry {
  query: string;
  amountMinor: number;
  appointmentAt: string;
  concept: string;
  depositMinor?: number;
}

export type StepOp =
  | { kind: "drafts"; entries: DraftEntry[] }
  | { kind: "remind"; id: string; at: string }
  | {
      kind: "attendance";
      id: string;
      value: "attended" | "missed" | "cancelled";
    }
  | { kind: "event"; title: string; start: string; end: string }
  | { kind: "patient"; alias: string; phone: string; consent: boolean }
  | { kind: "move"; id: string; at: string }
  | { kind: "message"; phone: string; text: string }
  | { kind: "cancel"; id: string };

/** Tope del texto de `Mensaje` (contrato: 1 a 250 caracteres). */
const MESSAGE_MAX = 250;

const norm = (v: string) =>
  v.normalize("NFKD").replace(/\p{M}/gu, "").trim().toLowerCase();

function validDay(value: string): boolean {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(`${value}T00:00:00Z`)) &&
    new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value
  );
}

function validInstant(value: string): boolean {
  return (
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:\d{2})$/.test(
      value,
    ) &&
    validDay(value.slice(0, 10)) &&
    Number.isFinite(Date.parse(value))
  );
}

function moneyMinor(value: string): number | null {
  const text = value.trim();
  if (!/^\d{1,7}(?:\.\d{1,2})?$/.test(text)) return null;
  const [units = "0", decimals = ""] = text.split(".");
  const result = Number(units) * 100 + Number(decimals.padEnd(2, "0"));
  return result > 0 && result <= 100_000_000 ? result : null;
}

const ATTENDANCE = {
  asistio: "attended",
  falto: "missed",
  cancelada: "cancelled",
} as const;

export function parseStep(text: string): StepOp | null {
  const [head = "", ...rest] = text.trim().split(/\s+/);
  const command = norm(head);
  const args = rest.join(" ");
  const parts = args.split("|").map((v) => v.trim());

  if (command === "cobrar" || command === "cita") {
    const entries: DraftEntry[] = [];
    for (const line of args.split(";")) {
      const [
        query = "",
        amount = "",
        appointmentAt = "",
        concept = "Consulta",
        deposit = "",
      ] = line.split("|").map((v) => v.trim());
      const amountMinor =
        moneyMinor(amount.replace(/^\$\s*|\s*(mxn|pesos?)$/gi, "")) ?? 0;
      // «anticipo 200», «anticipo 30%» (sobre este cobro, al peso) o «sin anticipo».
      const raw = deposit.replace(/^anticipo\s*/i, "").trim();
      const percent = /^(\d{1,2})\s*%$/.exec(raw);
      const depositMinor = !deposit
        ? undefined
        : norm(deposit) === "sin anticipo"
          ? undefined
          : percent
            ? Number(percent[1]) >= 1 && Number(percent[1]) <= 90
              ? depositFor(amountMinor, {
                  depositMinor: 0,
                  depositPercent: Number(percent[1]),
                }) || undefined
              : -1
            : (moneyMinor(raw) ?? -1);
      const ok =
        query.length > 0 &&
        query.length <= 80 &&
        amountMinor > 0 &&
        validInstant(appointmentAt) &&
        concept.length > 0 &&
        concept.length <= 40 &&
        (depositMinor === undefined ||
          (depositMinor > 0 && depositMinor < amountMinor));
      if (!ok) return null;
      entries.push({
        query,
        amountMinor,
        appointmentAt,
        concept,
        ...(depositMinor !== undefined ? { depositMinor } : {}),
      });
    }
    return entries.length > 0 && entries.length <= 5
      ? { kind: "drafts", entries }
      : null;
  }
  if (command === "recordar")
    return parts[0] && /^[\w-]+$/.test(parts[0]) && validInstant(parts[1] ?? "")
      ? { kind: "remind", id: parts[0], at: parts[1] ?? "" }
      : null;
  if (command === "cancelar")
    return /^[\w-]+$/.test(args.trim())
      ? { kind: "cancel", id: args.trim() }
      : null;
  if (command === "mover")
    return parts.length === 2 &&
      parts[0] &&
      /^[\w-]+$/.test(parts[0]) &&
      validInstant(parts[1] ?? "")
      ? { kind: "move", id: parts[0], at: parts[1] ?? "" }
      : null;
  if (command === "mensaje") {
    // El texto puede llevar «|»: lo que sigue al primero es el mensaje.
    const bar = args.indexOf("|");
    const phone = bar === -1 ? "" : args.slice(0, bar).trim();
    const body = bar === -1 ? "" : args.slice(bar + 1).trim();
    return /^\d{10}$/.test(phone) &&
      body.length > 0 &&
      body.length <= MESSAGE_MAX
      ? { kind: "message", phone, text: body }
      : null;
  }
  if (command === "asistencia") {
    const value = ATTENDANCE[norm(parts[1] ?? "") as keyof typeof ATTENDANCE];
    return parts[0] && /^[\w-]+$/.test(parts[0]) && value
      ? { kind: "attendance", id: parts[0], value }
      : null;
  }
  if (command === "evento") {
    const [title = "", start = "", end = ""] = parts;
    const span = Date.parse(end) - Date.parse(start);
    return parts.length === 3 &&
      title.length > 0 &&
      title.length <= 80 &&
      validInstant(start) &&
      validInstant(end) &&
      span > 0 &&
      span <= 12 * 3_600_000
      ? { kind: "event", title, start, end }
      : null;
  }
  if (command === "paciente") {
    const [alias = "", phone = "", consent = ""] = parts;
    return alias &&
      alias.length <= 80 &&
      /^\d{10}$/.test(phone) &&
      ["si", "no"].includes(norm(consent))
      ? { kind: "patient", alias, phone, consent: norm(consent) === "si" }
      : null;
  }
  return null;
}
