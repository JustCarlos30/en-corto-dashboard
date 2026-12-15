import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { unwrap } from "../api/client";
import type { Charge } from "../api/types";
import { useApi } from "../app/context";
import { useResource } from "../app/useResource";
import {
  Empty,
  ErrorState,
  isUnpaid,
  Loading,
  PageHeader,
  StatusBadge,
} from "../components/ui";
import { useLive } from "../events/EventsProvider";
import {
  formatDate,
  formatMoney,
  formatTime,
  maskedPhone,
  shiftDay,
  todayMx,
} from "../lib/format";

/** «Van X de Y · $ confirmado»: solo cuenta lo que la API marca verified. */
export function daySummary(items: Charge[]) {
  const counted = items.filter((c) => c.status !== "cancelled");
  const paid = counted.filter((c) => c.status === "verified");
  return {
    paid: paid.length,
    total: counted.length,
    confirmedMinor: paid.reduce((sum, c) => sum + c.amountMinor, 0),
    pending: counted.filter(
      (c) => c.status === "pending" || c.status === "unknown",
    ),
  };
}

export function Hoy() {
  const api = useApi();
  const [today, setToday] = useState(() => todayMx());
  // null = sigue a «hoy»: si la pestaña queda abierta pasada la medianoche,
  // cambia de día sola. Con un día elegido a mano se queda ahí.
  const [picked, setPicked] = useState<string | null>(null);
  const day = picked ?? today;
  const isToday = day === today;

  useEffect(() => {
    const timer = setInterval(() => setToday(todayMx()), 60_000);
    return () => clearInterval(timer);
  }, []);

  function goTo(next: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(next)) return;
    setPicked(next === today ? null : next);
  }

  const agenda = useResource(
    (signal) =>
      unwrap(api.GET("/agenda", { params: { query: { day } }, signal })),
    [api, day],
  );
  const plans = useResource(
    (signal) =>
      unwrap(
        api.GET("/plans", {
          params: { query: { status: "pending", limit: 5 } },
          signal,
        }),
      ),
    [api],
  );
  useLive(
    ["charge.updated", "payment.verified"],
    useCallback(() => agenda.reload(), [agenda.reload]),
  );
  useLive(
    ["plan.created", "plan.updated", "local.plans"],
    useCallback(() => plans.reload(), [plans.reload]),
  );

  const summary = agenda.data ? daySummary(agenda.data.items) : null;
  const pendingPlan = plans.data?.items[0];

  return (
    <section aria-labelledby="t-hoy">
      <PageHeader title={isToday ? "Hoy" : formatDate(day)}>
        {isToday && <span className="muted">{formatDate(day)}</span>}
        <Link to="/nuevo" className="btn primary">
          Nuevo
        </Link>
      </PageHeader>
      <h2 id="t-hoy" className="sr-only">
        {isToday ? "Agenda de hoy" : `Agenda del ${formatDate(day)}`}
      </h2>
      <div className="day-nav" role="group" aria-label="Cambiar de día">
        <button
          className="btn"
          type="button"
          aria-label="Día anterior"
          onClick={() => goTo(shiftDay(day, -1))}
        >
          ← Anterior
        </button>
        <button
          className="btn"
          type="button"
          disabled={isToday}
          onClick={() => setPicked(null)}
        >
          Hoy
        </button>
        <button
          className="btn"
          type="button"
          aria-label="Día siguiente"
          onClick={() => goTo(shiftDay(day, 1))}
        >
          Siguiente →
        </button>
        <label className="day-pick">
          <span className="sr-only">Ir a un día</span>
          <input
            type="date"
            value={day}
            onChange={(e) => goTo(e.target.value)}
          />
        </label>
      </div>

      {summary && (
        <div className="tally" aria-live="polite">
          <p className="tally-main">
            Van <strong>{summary.paid}</strong> de{" "}
            <strong>{summary.total}</strong>
          </p>
          <p className="tally-sub">
            <strong>{formatMoney(summary.confirmedMinor)}</strong> confirmados
            por el banco
          </p>
          <div className="meter" aria-hidden="true">
            <span
              style={{
                width: summary.total
                  ? `${(summary.paid / summary.total) * 100}%`
                  : 0,
              }}
            />
          </div>
        </div>
      )}

      {pendingPlan && (
        <Link to="/planes" className="callout">
          <span>
            <strong>Plan por aprobar</strong> · {pendingPlan.steps.length}{" "}
            paso(s). No se manda nada sin tu sí.
          </span>
          <span aria-hidden="true">→</span>
        </Link>
      )}

      {agenda.loading ? (
        <Loading label="Cargando la agenda" />
      ) : agenda.error && !agenda.data ? (
        <ErrorState error={agenda.error} onRetry={agenda.reload} />
      ) : agenda.data && agenda.data.items.length === 0 ? (
        <Empty title={isToday ? "Hoy no hay citas." : "No hay citas ese día."}>
          Cuando agendes una cita{isToday ? " de hoy" : ""} aparecerá aquí.{" "}
          <Link to="/nuevo?tipo=cita">Nueva cita</Link>
        </Empty>
      ) : (
        <ul
          className="list"
          aria-label={isToday ? "Citas de hoy" : `Citas del ${formatDate(day)}`}
        >
          {agenda.data?.items.map((c) => (
            <li
              key={c.id}
              className={isUnpaid(c.status) ? "with-action" : undefined}
            >
              <Link to={`/cobros/${c.id}`} className="list-row">
                <span className="time">{formatTime(c.appointmentAt)}</span>
                <span className="who">
                  <strong>{c.patient.alias}</strong>
                  <span className="muted mono">
                    {maskedPhone(c.patient.phoneLast4)}
                  </span>
                </span>
                <span className="amount">{formatMoney(c.amountMinor)}</span>
                <StatusBadge status={c.status} />
              </Link>
              {isUnpaid(c.status) && (
                <Link
                  to={`/nuevo?tipo=recordar&cobro=${c.id}`}
                  className="btn small"
                  aria-label={`Recordar el pago a ${c.patient.alias}`}
                >
                  Recordar
                </Link>
              )}
            </li>
          ))}
        </ul>
      )}
      {summary && summary.pending.length > 0 && (
        <p className="hint">
          Una captura o un «ya pagué» no cuenta: solo pasa a «¡Ya cayó!» cuando
          el banco confirma.
        </p>
      )}
    </section>
  );
}
