// La semana a la vista: 7 días desde hoy, cada uno con sus citas como puntos
// (lleno = pagada, confirmada por el banco; hueco = todavía no). Tocar un día
// lo elige; quién lo use decide qué enseñar de ese día.
import { useCallback } from "react";
import { unwrap } from "../api/client";
import { useApi } from "../app/context";
import { useResource } from "../app/useResource";
import { useLive } from "../events/EventsProvider";
import { formatDate } from "../lib/format";
import {
  type DayCount,
  dayCount,
  dayLabel,
  dayNumber,
  weekDays,
  weekdayShort,
} from "../lib/week";

/** Hasta tres puntos; un día más lleno lleva un punto y su número. */
const MAX_DOTS = 3;

/** Las citas de los 7 días desde `start`, vivas con los pagos que caen. */
export function useWeek(start: string) {
  const api = useApi();
  const week = useResource(
    async (signal) => {
      const days = weekDays(start);
      const pages = await Promise.all(
        days.map((day) =>
          unwrap(api.GET("/agenda", { params: { query: { day } }, signal })),
        ),
      );
      return days.map((day, i) => ({ day, items: pages[i]?.items ?? [] }));
    },
    [api, start],
  );
  useLive(
    ["charge.updated", "payment.verified", "plan.updated"],
    useCallback(() => week.reload(), [week.reload]),
  );
  return week;
}

export function WeekStrip({
  start,
  days,
  selected,
  onPick,
}: {
  /** Hoy: el primer día de la tira. */
  start: string;
  /** Sin datos todavía: la tira sale con los días y sin puntos. */
  days?: readonly DayCount[];
  selected: string;
  onPick: (day: string) => void;
}) {
  const counts: readonly DayCount[] =
    days ?? weekDays(start).map((day) => dayCount(day, []));
  return (
    <ul className="week" aria-label="Tu semana, día por día">
      {counts.map((c) => {
        const open = c.total - c.paid;
        // Pocas citas: un punto cada una. Muchas: un punto y cuántas son.
        const many = c.total > MAX_DOTS;
        const dots = many
          ? [open === 0 ? "paid" : "open"]
          : [
              ...Array.from({ length: c.paid }, () => "paid"),
              ...Array.from({ length: open }, () => "open"),
            ];
        return (
          <li key={c.day}>
            <button
              type="button"
              className="week-day"
              aria-pressed={c.day === selected}
              aria-label={`${c.day === start ? "Hoy, " : ""}${formatDate(c.day)}: ${dayLabel(c)}`}
              onClick={() => onPick(c.day)}
            >
              <span className="week-name">
                {c.day === start ? "hoy" : weekdayShort(c.day)}
              </span>
              <span className="week-num">{dayNumber(c.day)}</span>
              <span className="week-dots" aria-hidden="true">
                {dots.map((kind, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: puntos iguales y sin estado
                  <i key={i} className={kind} />
                ))}
                {many && <b>{c.total}</b>}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
