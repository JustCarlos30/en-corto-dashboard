import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { unwrap } from "../api/client";
import { useVocab } from "../app/business";
import { useApi } from "../app/context";
import { useResource } from "../app/useResource";
import { ListSkeleton } from "../components/Skeleton";
import {
  Empty,
  ErrorState,
  isUnpaid,
  PageHeader,
  StatusBadge,
} from "../components/ui";
import { useWeek, WeekStrip } from "../components/WeekStrip";
import { useLive } from "../events/EventsProvider";
import { daySummary } from "../lib/day";
import {
  formatDate,
  formatMoney,
  formatTime,
  maskedPhone,
  shiftDay,
  todayMx,
} from "../lib/format";
import { dayCount } from "../lib/week";

export { daySummary };

/** Cuenta nueva: sin pacientes ni citas, estos son los primeros pasos. */
function FirstSteps() {
  const v = useVocab();
  const api = useApi();
  const patients = useResource(
    (signal) =>
      unwrap(api.GET("/patients", { params: { query: { limit: 1 } }, signal })),
    [api],
  );
  if (patients.data && patients.data.items.length === 0)
    return (
      <Empty title="Tu cuenta está lista. Empecemos.">
        <ol className="first-steps">
          <li>
            <Link to="/pacientes">Guarda a tu primer {v.client}</Link> con su
            número y su permiso para escribirle.
          </li>
          <li>
            <Link to="/nuevo?tipo=cita">Agenda su cita</Link> y tu equipo te
            propone el cobro; tú apruebas.
          </li>
          <li>
            Revisa tu{" "}
            <Link to="/conectores">cuenta bancaria y tu calendario</Link>.
          </li>
          <li>
            Opcional: define <Link to="/alma">el alma de tu equipo</Link>, cómo
            habla y cómo trabaja con tus {v.clients}.
          </li>
        </ol>
      </Empty>
    );
  return (
    <Empty title="Hoy no hay citas.">
      Cuando agendes una cita de hoy aparecerá aquí.{" "}
      <Link to="/nuevo?tipo=cita">Nueva cita</Link>
    </Empty>
  );
}

export function Hoy() {
  const v = useVocab();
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
          params: { query: { status: "pending", limit: 20 } },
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

  const week = useWeek(today);
  const summary = agenda.data ? daySummary(agenda.data.items) : null;
  const pendingPlans = plans.data?.items ?? [];
  const fromPatients = pendingPlans.filter(
    (p) => p.source === "patient",
  ).length;

  return (
    <section aria-labelledby="t-hoy">
      <PageHeader title={isToday ? "Hoy" : formatDate(day)}>
        {isToday && <span className="muted">{formatDate(day)}</span>}
        <Link className="btn primary small" to="/nuevo">
          Nuevo
        </Link>
      </PageHeader>
      <h2 id="t-hoy" className="sr-only">
        {isToday ? "Agenda de hoy" : `Agenda del ${formatDate(day)}`}
      </h2>
      <WeekStrip
        start={today}
        days={week.data?.map((d) => dayCount(d.day, d.items))}
        selected={day}
        onPick={goTo}
      />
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

      {summary && summary.total > 0 && (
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

      {pendingPlans.length > 0 && (
        <Link to="/planes" className="callout">
          <span>
            <strong>
              {pendingPlans.length === 1
                ? "Plan por aprobar"
                : `${pendingPlans.length} planes por aprobar`}
            </strong>
            {fromPatients > 0 &&
              ` · ${
                fromPatients === 1
                  ? `uno es un pedido de un ${v.client}`
                  : `${fromPatients} son pedidos de ${v.clients}`
              }`}
            . No se manda nada sin tu sí.
          </span>
          <span aria-hidden="true">→</span>
        </Link>
      )}

      {agenda.loading ? (
        <ListSkeleton label="Cargando la agenda" rows={4} />
      ) : agenda.error && !agenda.data ? (
        <ErrorState error={agenda.error} onRetry={agenda.reload} />
      ) : agenda.data && agenda.data.items.length === 0 ? (
        isToday ? (
          <FirstSteps />
        ) : (
          <Empty title="No hay citas ese día.">
            Cuando agendes una cita aparecerá aquí.{" "}
            <Link to="/nuevo?tipo=cita">Nueva cita</Link>
          </Empty>
        )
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
                <StatusBadge
                  status={c.status}
                  attendanceOnly={c.attendanceOnly}
                />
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
