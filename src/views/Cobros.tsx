import { type FormEvent, useCallback, useState } from "react";
import { Link, useParams } from "react-router";
import { errorMessage, unwrap } from "../api/client";
import type { Charge, PaymentStatus } from "../api/types";
import { useApi } from "../app/context";
import { useResource } from "../app/useResource";
import {
  canCancel,
  Empty,
  ErrorState,
  Loading,
  PageHeader,
  STATUS_OPTIONS,
  StatusBadge,
} from "../components/ui";
import { useLive } from "../events/EventsProvider";
import {
  formatDate,
  formatDateTime,
  formatMoney,
  formatTime,
  maskedPhone,
  shiftDay,
  todayMx,
} from "../lib/format";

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
        <Loading label="Cargando cobros" />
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
                  <StatusBadge status={c.status} />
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
      const updated = await unwrap(
        api.POST("/charges/{id}/cancel", { params: { path: { id } } }),
      );
      charge.setData(() => updated);
      setConfirming(false);
    } catch (cause) {
      setError(errorMessage(cause));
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
        <Loading label="Cargando cobro" />
      ) : charge.error && !c ? (
        <ErrorState error={charge.error} onRetry={charge.reload} />
      ) : c ? (
        <>
          <PageHeader title={c.patient.alias}>
            <StatusBadge status={c.status} />
          </PageHeader>
          <dl className="summary card">
            <dt>Paciente</dt>
            <dd>
              <Link to={`/pacientes/${c.patient.id}`}>{c.patient.alias}</Link>{" "}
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
                <dt>Total de la consulta</dt>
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
                <dd>{formatDateTime(c.verifiedAt)}</dd>
              </>
            )}
          </dl>
          {c.status !== "verified" && c.status !== "cancelled" && (
            <p className="hint">
              Este cobro todavía no está pagado. Solo cuenta cuando el banco lo
              confirma.
            </p>
          )}
          {canCancel(c.status) &&
            (confirming ? (
              <div
                className="card confirm"
                role="group"
                aria-label="Confirmar cancelación"
              >
                <p>
                  ¿Cancelar este cobro de {formatMoney(c.amountMinor)}? La
                  paciente ya no podrá pagarlo.
                </p>
                <div className="row">
                  <button
                    className="btn danger"
                    type="button"
                    onClick={cancel}
                    disabled={busy}
                  >
                    {busy ? "Cancelando…" : "Sí, cancelar"}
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
            ))}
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
