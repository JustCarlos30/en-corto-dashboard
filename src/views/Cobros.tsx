import {
  type FormEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { Link, useParams } from "react-router";
import { errorMessage, unwrap, unwrapWithStatus } from "../api/client";
import type { Charge, PaymentStatus } from "../api/types";
import { useVocab } from "../app/business";
import { useApi } from "../app/context";
import { useResource } from "../app/useResource";
import { AgentTag } from "../components/AgentAvatar";
import { DetailSkeleton, ListSkeleton } from "../components/Skeleton";
import {
  canCancel,
  codiAlreadySent,
  Empty,
  ErrorState,
  isUnpaid,
  PageHeader,
  STATUS_OPTIONS,
  StatusBadge,
} from "../components/ui";
import { useLive } from "../events/EventsProvider";
import { AGENT_FOR_PAYMENT } from "../lib/agents";
import { cap, theVisit } from "../lib/business";
import {
  formatDate,
  formatDateTime,
  formatMoney,
  formatTime,
  maskedPhone,
  shiftDay,
  todayMx,
} from "../lib/format";
import { canMove } from "../lib/planSteps";
import { chargeClosed, pollUntil } from "../lib/settle";
import { chargeTimeline } from "../lib/timeline";

interface Filters {
  from: string;
  to: string;
  status: PaymentStatus | "";
}

export function Cobros() {
  const api = useApi();
  const [draft, setDraft] = useState<Filters>(() => ({
    from: shiftDay(todayMx(), -7),
    to: todayMx(),
    status: "",
  }));
  const [filters, setFilters] = useState<Filters>(draft);
  const [extra, setExtra] = useState<{
    items: Charge[];
    cursor: string | null;
  } | null>(null);
  const [moreError, setMoreError] = useState<string | null>(null);

  const query = useCallback(
    (cursor?: string) => ({
      ...(filters.from ? { from: filters.from } : {}),
      ...(filters.to ? { to: filters.to } : {}),
      ...(filters.status ? { status: filters.status } : {}),
      ...(cursor ? { cursor } : {}),
      limit: 50,
    }),
    [filters],
  );

  const list = useResource(
    (signal) => {
      setExtra(null);
      return unwrap(
        api.GET("/charges", { params: { query: query() }, signal }),
      );
    },
    [api, query],
  );
  useLive(
    ["charge.updated", "payment.verified"],
    useCallback(() => list.reload(), [list.reload]),
  );

  const items = [...(list.data?.items ?? []), ...(extra?.items ?? [])];
  const nextCursor = extra ? extra.cursor : (list.data?.nextCursor ?? null);

  async function more() {
    if (!nextCursor) return;
    setMoreError(null);
    try {
      const page = await unwrap(
        api.GET("/charges", { params: { query: query(nextCursor) } }),
      );
      setExtra((prev) => ({
        items: [...(prev?.items ?? []), ...page.items],
        cursor: page.nextCursor,
      }));
    } catch (cause) {
      setMoreError(errorMessage(cause));
    }
  }

  function apply(event: FormEvent) {
    event.preventDefault();
    setFilters(draft);
  }

  return (
    <section>
      <PageHeader title="Cobros" />
      <form className="filters" onSubmit={apply} aria-label="Filtros de cobros">
        <label className="field">
          <span>Desde</span>
          <input
            type="date"
            value={draft.from}
            onChange={(e) => setDraft({ ...draft, from: e.target.value })}
          />
        </label>
        <label className="field">
          <span>Hasta</span>
          <input
            type="date"
            value={draft.to}
            onChange={(e) => setDraft({ ...draft, to: e.target.value })}
          />
        </label>
        <label className="field">
          <span>Estado</span>
          <select
            value={draft.status}
            onChange={(e) =>
              setDraft({
                ...draft,
                status: e.target.value as Filters["status"],
              })
            }
          >
            <option value="">Todos</option>
            {STATUS_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <button className="btn" type="submit">
          Filtrar
        </button>
      </form>

      {list.loading ? (
        <ListSkeleton label="Cargando cobros" lead="date" />
      ) : list.error && !list.data ? (
        <ErrorState error={list.error} onRetry={list.reload} />
      ) : items.length === 0 ? (
        <Empty title="No hay cobros con esos filtros." />
      ) : (
        <>
          <ul className="list" aria-label="Cobros" aria-busy={list.refreshing}>
            {items.map((c) => (
              <li key={c.id}>
                <Link to={`/cobros/${c.id}`} className="list-row">
                  <span className="time">
                    <span>{formatDate(c.appointmentAt)}</span>
                    <span className="muted small">
                      {formatTime(c.appointmentAt)}
                    </span>
                  </span>
                  <span className="who">
                    <strong>{c.patient.alias}</strong>
                    <span className="muted">{c.concept}</span>
                  </span>
                  <span className="amount">{formatMoney(c.amountMinor)}</span>
                  <StatusBadge
                    status={c.status}
                    attendanceOnly={c.attendanceOnly}
                  />
                </Link>
              </li>
            ))}
          </ul>
          {nextCursor && (
            <button className="btn block" type="button" onClick={more}>
              Cargar más
            </button>
          )}
          {moreError && (
            <p className="error" role="alert">
              {moreError}
            </p>
          )}
        </>
      )}
    </section>
  );
}

export function CobroDetalle() {
  const v = useVocab();
  const { id = "" } = useParams();
  const api = useApi();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const charge = useResource(
    (signal) =>
      unwrap(api.GET("/charges/{id}", { params: { path: { id } }, signal })),
    [api, id],
  );
  /** Cancelación en cola (202): la hace el worker y llega `charge.updated`. */
  const [queued, setQueued] = useState(false);
  const poll = useRef<AbortController | null>(null);
  const status = charge.data?.status;
  useEffect(() => {
    if (queued && status && chargeClosed(status)) {
      poll.current?.abort();
      setQueued(false);
    }
  }, [queued, status]);
  useEffect(() => () => poll.current?.abort(), []);
  useLive(
    ["charge.updated", "payment.verified"],
    useCallback(
      (signal) => {
        if (
          signal.type === "reset" ||
          ("data" in signal &&
            "chargeId" in signal.data &&
            signal.data.chargeId === id)
        ) {
          charge.reload();
        }
      },
      [charge.reload, id],
    ),
  );

  async function cancel() {
    setBusy(true);
    setError(null);
    try {
      const r = await unwrapWithStatus(
        api.POST("/charges/{id}/cancel", { params: { path: { id } } }),
      );
      charge.setData(() => r.data);
      setConfirming(false);
      if (r.status === 202 && !chargeClosed(r.data.status)) {
        setQueued(true);
        poll.current?.abort();
        const ctl = new AbortController();
        poll.current = ctl;
        void pollUntil(
          () => unwrap(api.GET("/charges/{id}", { params: { path: { id } } })),
          (x) => chargeClosed(x.status),
          { signal: ctl.signal },
        ).then(({ value, settled }) => {
          if (ctl.signal.aborted) return;
          if (value) charge.setData(() => value);
          setQueued(false);
          if (!settled)
            setError(
              "La cancelación sigue en proceso; el cobro se actualizará solo.",
            );
        });
      }
    } catch (cause) {
      // 404/409: el motivo del servidor tal cual («Ese cobro ya se pagó…»).
      setError(errorMessage(cause));
      setConfirming(false);
      charge.reload();
    } finally {
      setBusy(false);
    }
  }

  const c = charge.data;
  return (
    <section>
      <p>
        <Link to="/cobros" className="back">
          ← Cobros
        </Link>
      </p>
      {charge.loading ? (
        <DetailSkeleton label="Cargando cobro" fields={6} />
      ) : charge.error && !c ? (
        <ErrorState error={charge.error} onRetry={charge.reload} />
      ) : c ? (
        <>
          <PageHeader title={c.patient.alias}>
            <StatusBadge status={c.status} attendanceOnly={c.attendanceOnly} />
          </PageHeader>
          <dl className="summary card">
            <dt>{cap(v.client)}</dt>
            <dd>
              {c.patient.id ? (
                <Link to={`/pacientes/${c.patient.id}`}>{c.patient.alias}</Link>
              ) : (
                // Ya no está en el directorio (id null en el contrato).
                c.patient.alias
              )}{" "}
              <span className="muted mono">
                {maskedPhone(c.patient.phoneLast4)}
              </span>
            </dd>
            <dt>Cita</dt>
            <dd>{formatDateTime(c.appointmentAt)}</dd>
            <dt>Concepto</dt>
            <dd>{c.concept}</dd>
            <dt>Importe</dt>
            <dd>{formatMoney(c.amountMinor)}</dd>
            {c.totalMinor !== undefined && c.totalMinor !== c.amountMinor && (
              <>
                <dt>Total de {theVisit(v)}</dt>
                <dd>{formatMoney(c.totalMinor)}</dd>
              </>
            )}
            {c.depositMinor !== undefined && c.depositMinor > 0 && (
              <>
                <dt>Anticipo</dt>
                <dd>{formatMoney(c.depositMinor)}</dd>
              </>
            )}
            <dt>Forma</dt>
            <dd>
              {c.payMethod === "qr"
                ? "QR CoDi"
                : c.payMethod === "push"
                  ? "Cobro a su banco (CoDi)"
                  : "—"}
            </dd>
            <dt>Creado</dt>
            <dd>{formatDateTime(c.createdAt)}</dd>
            {c.expiresAt && (
              <>
                <dt>Vence</dt>
                <dd>{formatDateTime(c.expiresAt)}</dd>
              </>
            )}
            {c.status === "verified" && c.verifiedAt && (
              <>
                <dt>Confirmado por el banco</dt>
                <dd>
                  {formatDateTime(c.verifiedAt)}{" "}
                  <AgentTag agent={AGENT_FOR_PAYMENT} />
                </dd>
              </>
            )}
          </dl>
          <section className="registro" aria-labelledby="t-registro">
            <h2 id="t-registro" className="section-title">
              Registro
            </h2>
            <ol className="timeline">
              {chargeTimeline(c).map((item) => (
                <li key={item.key} className={item.state}>
                  <span className="timeline-mark" aria-hidden="true" />
                  <span className="timeline-body">
                    <span>{item.label}</span>
                    <span className="timeline-meta">
                      {item.at
                        ? formatDateTime(item.at)
                        : item.state === "next"
                          ? "Pendiente"
                          : ""}
                      {item.agent && <AgentTag agent={item.agent} />}
                    </span>
                  </span>
                </li>
              ))}
            </ol>
          </section>
          {c.status !== "verified" && c.status !== "cancelled" && (
            <p className="hint">
              Este cobro todavía no está pagado. Solo cuenta cuando el banco lo
              confirma.
            </p>
          )}
          <section className="actions" aria-label="Acciones de esta cita">
            <h2 className="section-title">Acciones</h2>
            <div className="row wrap">
              {isUnpaid(c.status) && (
                <Link className="btn" to={`/nuevo?tipo=recordar&cobro=${c.id}`}>
                  Mandar recordatorio
                </Link>
              )}
              {c.attendance === "scheduled" && (
                <Link
                  className="btn"
                  to={`/nuevo?tipo=asistencia&cobro=${c.id}`}
                >
                  Marcar asistencia
                </Link>
              )}
              {canMove(c) && (
                <Link
                  className="btn"
                  to={`/nuevo?tipo=reagendar&cobro=${c.id}`}
                >
                  Reagendar
                </Link>
              )}
              {c.patient.id && (
                <Link
                  className="btn"
                  to={`/nuevo?tipo=mensaje&paciente=${c.patient.id}`}
                >
                  Escribirle a {c.patient.alias}
                </Link>
              )}
              {c.patient.id && (
                <Link
                  className="btn"
                  to={`/nuevo?tipo=cita&paciente=${c.patient.id}`}
                >
                  Nueva cita con {c.patient.alias}
                </Link>
              )}
            </div>
          </section>
          {queued ? (
            <p className="notice" role="status">
              Cancelando… el cobro se actualiza en cuanto termine.
            </p>
          ) : (
            canCancel(c.status) &&
            (confirming ? (
              <div
                className="card confirm"
                role="group"
                aria-label="Confirmar cancelación"
              >
                <p>
                  ¿Cancelar este cobro de {formatMoney(c.amountMinor)} a{" "}
                  {c.patient.alias}? Se cierra su conversación y ya no se le
                  manda nada.
                </p>
                {codiAlreadySent(c.status) && (
                  <p className="muted small">
                    El cobro CoDi que ya le llegó no se puede retirar de su
                    banco: si lo paga, el pago cuenta igual y nunca se cobra dos
                    veces.
                  </p>
                )}
                <div className="row">
                  <button
                    className="btn danger"
                    type="button"
                    onClick={cancel}
                    disabled={busy}
                  >
                    {busy ? "Cancelando…" : "Sí, cancelar cobro"}
                  </button>
                  <button
                    className="btn ghost"
                    type="button"
                    onClick={() => setConfirming(false)}
                    disabled={busy}
                  >
                    No
                  </button>
                </div>
              </div>
            ) : (
              <button
                className="btn ghost danger"
                type="button"
                onClick={() => setConfirming(true)}
              >
                Cancelar cobro
              </button>
            ))
          )}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
        </>
      ) : null}
    </section>
  );
}
