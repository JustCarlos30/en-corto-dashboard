// La semana que viene, día por día: 7 días desde hoy (lo que importa es lo que
// falta). Sale de la misma agenda que la vista de un día; aquí solo se cuenta.
import type { Charge } from "../api/types";
import { shiftDay, TZ } from "./format";

export const WEEK_DAYS = 7;

/** Los 7 días que empiezan en `start` (AAAA-MM-DD). */
export function weekDays(start: string): string[] {
  return Array.from({ length: WEEK_DAYS }, (_, i) => shiftDay(start, i));
}

export interface DayCount {
  day: string;
  /** Citas del día, sin las canceladas. */
  total: number;
  /** Las que el banco ya confirmó como pagadas. */
  paid: number;
}

/** Cuántas citas hay y cuántas ya cayeron. Solo `verified` cuenta como pagada. */
export function dayCount(day: string, items: readonly Charge[]): DayCount {
  const counted = items.filter((c) => c.status !== "cancelled");
  return {
    day,
    total: counted.length,
    paid: counted.filter((c) => c.status === "verified").length,
  };
}

const noon = (day: string) => new Date(`${day}T12:00:00Z`);

/** «lun», «mar»… del día, en la zona del negocio. */
export function weekdayShort(day: string): string {
  return new Intl.DateTimeFormat("es-MX", { timeZone: TZ, weekday: "short" })
    .format(noon(day))
    .replace(".", "");
}

/** El número del día del mes. */
export const dayNumber = (day: string) => String(Number(day.slice(8, 10)));

/** «3 citas, 2 pagadas» para lectores de pantalla. */
export function dayLabel(count: DayCount): string {
  if (count.total === 0) return "sin citas";
  const cites = count.total === 1 ? "1 cita" : `${count.total} citas`;
  const paid =
    count.paid === 0
      ? "ninguna pagada"
      : count.paid === 1
        ? "1 pagada"
        : `${count.paid} pagadas`;
  return `${cites}, ${paid}`;
}
