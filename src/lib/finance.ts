// Finanzas: cuánto ha caído. Solo con campos reales: `Payment.amountMinor` y
// `verifiedAt` (lo que el banco confirmó) y `Charge.status`/`amountMinor`/
// `appointmentAt` (lo cobrado y lo que falta). Sin metas, sin proyecciones.
// Los días son de México; `today` lo da quien llama para que las pruebas no
// dependan del reloj. Mismas reglas que la app móvil (src/lib/finance.ts).
import type { Charge, Payment } from "../api/types";
import { shiftDay, todayMx } from "./format";

export type Period = "hoy" | "semana" | "mes";

export const PERIODS: { value: Period; label: string; long: string }[] = [
  { value: "hoy", label: "Hoy", long: "hoy" },
  { value: "semana", label: "7 días", long: "en los últimos 7 días" },
  { value: "mes", label: "Este mes", long: "este mes" },
];

/** Primer día (incluido) del periodo que termina hoy. */
export function periodStart(period: Period, today: string): string {
  if (period === "hoy") return today;
  if (period === "semana") return shiftDay(today, -6);
  return `${today.slice(0, 8)}01`;
}

export function inPeriod(day: string, period: Period, today: string): boolean {
  return day >= periodStart(period, today) && day <= today;
}

const dayOf = (iso: string) => todayMx(new Date(iso));

/** Lo que falta que caiga: mandado o por confirmar (no vencido, no rechazado). */
const WAITING: readonly Charge["status"][] = [
  "offered",
  "sending",
  "pending",
  "unknown",
];

export interface FinanceSummary {
  /** Confirmado por el banco en el periodo (por fecha de confirmación). */
  confirmedMinor: number;
  confirmedCount: number;
  /** Cobros del periodo (por fecha de la cita). */
  charges: number;
  paidCount: number;
  paidMinor: number;
  waitingCount: number;
  waitingMinor: number;
  /** Vencidos o rechazados: no se cobró. */
  lostCount: number;
  lostMinor: number;
}

export function summarize(
  payments: readonly Payment[],
  charges: readonly Charge[],
  period: Period,
  today: string,
): FinanceSummary {
  const pays = payments.filter((p) =>
    inPeriod(dayOf(p.verifiedAt), period, today),
  );
  const chs = charges.filter(
    (c) =>
      c.status !== "draft" &&
      c.status !== "cancelled" &&
      inPeriod(dayOf(c.appointmentAt), period, today),
  );
  const sum = (xs: readonly { amountMinor: number }[]) =>
    xs.reduce((n, x) => n + x.amountMinor, 0);
  const paid = chs.filter((c) => c.status === "verified");
  const waiting = chs.filter((c) => WAITING.includes(c.status));
  const lost = chs.filter(
    (c) => c.status === "expired" || c.status === "rejected",
  );
  return {
    confirmedMinor: sum(pays),
    confirmedCount: pays.length,
    charges: chs.length,
    paidCount: paid.length,
    paidMinor: sum(paid),
    waitingCount: waiting.length,
    waitingMinor: sum(waiting),
    lostCount: lost.length,
    lostMinor: sum(lost),
  };
}

export interface DayBar {
  day: string;
  /** Letra del día de la semana (L M M J V S D) para el eje. */
  label: string;
  minor: number;
}

const WEEKDAY = ["D", "L", "M", "M", "J", "V", "S"];

/** Confirmado por día, los últimos `days` días (el último es hoy). */
export function dailyConfirmed(
  payments: readonly Payment[],
  today: string,
  days = 7,
): DayBar[] {
  const by = new Map<string, number>();
  for (const p of payments) {
    const d = dayOf(p.verifiedAt);
    by.set(d, (by.get(d) ?? 0) + p.amountMinor);
  }
  return Array.from({ length: days }, (_, i) => {
    const day = shiftDay(today, i - (days - 1));
    const wd = new Date(`${day}T12:00:00Z`).getUTCDay();
    return { day, label: WEEKDAY[wd] as string, minor: by.get(day) ?? 0 };
  });
}

/** «Van X de N» del periodo, o «Sin cobros todavía» si no hay ninguno. */
export function progressText(s: FinanceSummary): string {
  if (s.charges === 0) return "Sin cobros todavía";
  return `Van ${s.paidCount} de ${s.charges}`;
}

/** Los pagos del periodo, lo más reciente primero. */
export function paymentsIn(
  payments: readonly Payment[],
  period: Period,
  today: string,
): Payment[] {
  return payments
    .filter((p) => inPeriod(dayOf(p.verifiedAt), period, today))
    .sort((a, b) => b.verifiedAt.localeCompare(a.verifiedAt));
}
