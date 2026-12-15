import { type FormEvent, useCallback, useState } from "react";
import { Link } from "react-router";
import { errorMessage, unwrap } from "../api/client";
import type { Payment } from "../api/types";
import { useApi } from "../app/context";
import { useResource } from "../app/useResource";
import { ListSkeleton } from "../components/Skeleton";
import { Empty, ErrorState, PageHeader } from "../components/ui";
import { useLive } from "../events/EventsProvider";
import {
  formatDateTime,
  formatMoney,
  plural,
  shiftDay,
  todayMx,
} from "../lib/format";

// Portal público de Banxico para descargar el CEP (comprobante electrónico de
// pago). El contrato v1 aún no entrega la clave de rastreo, así que el enlace
// abre el portal y la operadora la toma de su app bancaria.
const CEP_URL = "https://www.banxico.org.mx/cep/";

export function Pagos() {
  const api = useApi();
  const [range, setRange] = useState(() => ({
    from: shiftDay(todayMx(), -30),
    to: todayMx(),
  }));
  const [draft, setDraft] = useState(range);
  const [extra, setExtra] = useState<{
    items: Payment[];
    cursor: string | null;
  } | null>(null);
  const [moreError, setMoreError] = useState<string | null>(null);
  const list = useResource(
    (signal) => {
      setExtra(null);
      return unwrap(
        api.GET("/payments", {
          params: { query: { ...range, limit: 100 } },
          signal,
        }),
      );
    },
    [api, range],
  );
  useLive(
    ["payment.verified"],
    useCallback(() => list.reload(), [list.reload]),
  );

  const items = [...(list.data?.items ?? []), ...(extra?.items ?? [])];
  const nextCursor = extra ? extra.cursor : (list.data?.nextCursor ?? null);
  const total = items.reduce((sum, p) => sum + p.amountMinor, 0);

  async function more() {
    if (!nextCursor) return;
    setMoreError(null);
    try {
      const page = await unwrap(
        api.GET("/payments", {
          params: { query: { ...range, cursor: nextCursor, limit: 100 } },
        }),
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
    setRange(draft);
  }

  return (
    <section>
      <PageHeader title="Pagos" />
      <p className="muted lead">
        Solo pagos confirmados por el banco. Una captura nunca aparece aquí.
      </p>
      <form className="filters" onSubmit={apply} aria-label="Rango de pagos">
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
        <button className="btn" type="submit">
          Ver
        </button>
      </form>

      {list.loading ? (
        <ListSkeleton label="Cargando pagos" trailing={["amount", "btn"]} />
      ) : list.error && !list.data ? (
        <ErrorState error={list.error} onRetry={list.reload} />
      ) : items.length === 0 ? (
        <Empty title="No hay pagos confirmados en esas fechas." />
      ) : (
        <>
          <p className="tally-inline">
            {plural(items.length, "pago", "pagos")} ·{" "}
            <strong>{formatMoney(total)}</strong>
            {nextCursor && " (hay más)"}
          </p>
          <ul className="list" aria-label="Pagos confirmados">
            {items.map((p) => (
              <li key={p.chargeId} className="list-row static">
                <span className="time">
                  <span className="small">{formatDateTime(p.verifiedAt)}</span>
                </span>
                <span className="who">
                  <Link to={`/cobros/${p.chargeId}`}>
                    <strong>{p.alias}</strong>
                  </Link>
                  {p.concept && <span className="muted">{p.concept}</span>}
                </span>
                <span className="amount">{formatMoney(p.amountMinor)}</span>
                <a
                  className="btn ghost small"
                  href={CEP_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  CEP
                  <span className="sr-only">
                    {" "}
                    (abre Banxico en otra pestaña)
                  </span>
                </a>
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
          <p className="hint">
            El CEP de Banxico se descarga con la clave de rastreo que muestra tu
            app bancaria.
          </p>
        </>
      )}
    </section>
  );
}
