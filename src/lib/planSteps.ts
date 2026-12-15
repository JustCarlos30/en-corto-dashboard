// Pasos de POST /plans: una línea por paso, con el mismo formato que entiende
// `parseOperation` del backend («Cobrar 5512345678 | 550.00 | ISO | Consulta»).
// El formulario solo arma el texto; el servidor lo valida y la operadora aprueba.
import { TZ } from "./format";

/** México no tiene horario de verano desde 2022: el desfase es fijo. */
const MX_OFFSET = "-06:00";

export const CONCEPT_MAX = 40;
export const AMOUNT_MAX_MINOR = 10_000_000;

export type AttendanceValue = "asistio" | "falto" | "cancelada";

export const ATTENDANCE_LABEL: Record<AttendanceValue, string> = {
  asistio: "Asistió",
  falto: "Faltó",
  cancelada: "Canceló",
};

/** «2026-12-15» + «10:00» → «2026-12-15T10:00:00-06:00». */
export function mxInstant(day: string, time: string): string {
  return `${day}T${time}:00${MX_OFFSET}`;
}

export function validDayTime(day: string, time: string): boolean {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)
  )
    return false;
  const parsed = new Date(`${day}T12:00:00Z`);
  return (
    Number.isFinite(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === day
  );
}

/** Día y hora de México de un instante (`now + minutes`, a minutos cerrados). */
export function mxSlot(
  now: Date,
  plusMinutes = 0,
): { day: string; time: string } {
  const at = new Date(now.getTime() + plusMinutes * 60_000);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(at);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return {
    day: `${get("year")}-${get("month")}-${get("day")}`,
    time: `${get("hour")}:${get("minute")}`,
  };
}

export function isFuture(iso: string, now: Date = new Date()): boolean {
  return Date.parse(iso) > now.getTime();
}

/** El servidor separa campos con «|» y cobros con «;»: no pueden ir en el texto. */
export function hasSeparators(text: string): boolean {
  return /[|;]/.test(text);
}

export function pesosText(minor: number): string {
  return (minor / 100).toFixed(2);
}

export interface ChargeStepInput {
  /** «cobrar» o «cita»: el servidor los trata igual (cada cita lleva su cobro). */
  command: "Cobrar" | "Cita";
  /** Teléfono de 10 dígitos del paciente: resuelve a uno solo sin ambigüedad. */
  phone: string;
  amountMinor: number;
  appointmentAt: string;
  concept: string;
  depositMinor?: number;
}

export function chargeStep(input: ChargeStepInput): string {
  const fields = [
    input.phone,
    pesosText(input.amountMinor),
    input.appointmentAt,
    input.concept.trim(),
  ];
  if (input.depositMinor)
    fields.push(`anticipo ${pesosText(input.depositMinor)}`);
  return `${input.command} ${fields.join(" | ")}`;
}

export function remindStep(chargeId: string, at: string): string {
  return `Recordar ${chargeId} | ${at}`;
}

export function attendanceStep(chargeId: string, value: AttendanceValue) {
  return `Asistencia ${chargeId} | ${value}`;
}

/** `Mover <chargeId> | <ISO con zona>`: la operadora reagenda por su cuenta. */
export function moveStep(chargeId: string, at: string): string {
  return `Mover ${chargeId} | ${at}`;
}

/** Texto de `Mensaje`: de 1 a 250 caracteres (el servidor lo vuelve a revisar). */
export const MESSAGE_MAX = 250;
/** Máximo de mensajes por plan (uno por paciente). */
export const MESSAGES_PER_PLAN = 3;

/** `Mensaje <teléfono de 10 dígitos> | <texto>`. */
export function messageStep(phone: string, text: string): string {
  return `Mensaje ${phone} | ${text.trim()}`;
}

/**
 * ¿Se puede reagendar? No si está cancelada, ya se cerró (asistió o faltó) o
 * su cobro es un borrador o está en un estado de envío incierto (D17).
 */
export function canMove(charge: {
  status: string;
  attendance: string;
}): boolean {
  return (
    charge.attendance === "scheduled" &&
    charge.status !== "cancelled" &&
    !["draft", "sending", "unknown"].includes(charge.status)
  );
}

export function eventStep(title: string, start: string, end: string): string {
  const clean = title.replace(/[|;]/g, " ").replace(/\s+/g, " ").trim();
  return `Evento ${clean.slice(0, 80)} | ${start} | ${end}`;
}

/** Fin de una cita de una hora, en el mismo desfase. */
export function plusHour(day: string, time: string): string {
  const start = new Date(mxInstant(day, time));
  const end = new Date(start.getTime() + 3_600_000);
  const slot = mxSlot(end);
  return mxInstant(slot.day, slot.time);
}
