// Finanzas: cuánto ha caído. Lo confirmado por el banco (/payments) y el
// estado de los cobros (/charges) del periodo. Sin metas ni proyecciones; las
// cuentas viven en lib/finance.ts.
import { useCallback, useMemo, useState } from "react";
import { Link } from "react-router";
import { unwrap } from "../api/client";
import type { Charge } from "../api/types";
import { useApi } from "../app/context";
import { useResource } from "../app/useResource";
import { MoneySkeleton } from "../components/Skeleton";
import { Empty, ErrorState, PageHeader } from "../components/ui";
import { useLive } from "../events/EventsProvider";
import {
  dailyConfirmed,
  PERIODS,
  type Period,
  paymentsIn,
  periodStart,
  progressText,
  summarize,
} from "../lib/finance";
import {
  formatDate,
  formatDateTime,
  formatMoney,
  plural,
  shiftDay,
  todayMx,
} from "../lib/format";

function Bars({ bars }: { bars: ReturnType<typeof dailyConfirmed> }) {
  const max = Math.max(...bars.map((b) => b.minor), 1);
  const total = bars.reduce((n, b) => n + b.minor, 0);
  return (
    <figure className="bars-figure">
      <figcaption className="small strong">
        Confirmado por día · últimos 7 días
      </figcaption>
      <ul
        className="bars"
        aria-label={`Confirmado por día, últimos 7 días: ${formatMoney(total)} en total`}
      >
        {bars.map((b) => (
          <li key={b.day} className="bar">
            <span className="bar-value">
              {b.minor > 0 ? formatMoney(b.minor) : "—"}
            </span>
            <span className="bar-track" aria-hidden="true">
              <span
                className="bar-fill"
                style={{ height: `${(b.minor / max) * 100}%` }}
              />
            </span>
            <span className="bar-day" aria-hidden="true">
              {b.label}
            </span>
            <span className="sr-only">{formatDate(b.day)}</span>
          </li>
        ))}
      </ul>
    </figure>
  );
}

export function Finanzas() {
  const api = useApi();
  const [period, setPeriod] = useState<Period>("mes");
  const today = todayMx();
  const from = [
    periodStart("mes", today),
    shiftDay(today, -6),
  ].sort()[0] as string;
  const data = useResource(
    async (signal) => {
      const [payments, charges] = await Promise.all([
        unwrap(
          api.GET("/payments", {
            params: { query: { from, to: today, limit: 200 } },
            signal,
          }),
        ),
        unwrap(
          api.GET("/charges", {
            params: { query: { from, to: today, limit: 200 } },
            signal,
          }),
        ),
      ]);
      return {
        payments: payments.items,
        charges: charges.items as Charge[],
        more: Boolean(payments.nextCursor || charges.nextCursor),
      };
    },
    [api, from, today],
  );
  useLive(
    ["payment.verified", "charge.updated"],
    useCallback(() => data.reload(), [data.reload]),
  );

  const payments = data.data?.payments ?? [];
  const charges = data.data?.charges ?? [];
  const s = useMemo(
    () => summarize(payments, charges, period, today),
    [payments, charges, period, today],
  );
  const list = paymentsIn(payments, period, today);
  const long = PERIODS.find((p) => p.value === period)?.long ?? "";
  const empty = s.charges === 0 && s.confirmedCount === 0;

  return (
    <section aria-labelledby="t-finanzas">
      <PageHeader title="Finanzas" />
      <h2 id="t-finanzas" className="sr-only">
        Cuánto ha caído
      </h2>
      <p className="muted lead">
        Cuánto ha caído: solo cuenta lo que el banco confirmó. Una captura nunca
        cuenta.
      </p>
      <div className="tabs" role="group" aria-label="Periodo">
        {PERIODS.map((p) => (
          <button
            key={p.value}
            type="button"
            aria-pressed={period === p.value}
            onClick={() => setPeriod(p.value)}
          >
            {p.label}
          </button>
        ))}
      </div>

      {data.loading ? (
        <MoneySkeleton label="Cargando tus finanzas" />
      ) : data.error && !data.data ? (
        <ErrorState error={data.error} onRetry={data.reload} />
      ) : empty ? (
        <Empty title="Sin cobros todavía">
          Cuando el banco confirme tu primer pago {long}, aquí verás cuánto ha
          caído. Pídele un cobro a tu equipo en el <Link to="/">chat</Link>.
        </Empty>
      ) : (
        <>
          <div className="money-grid">
            <div className="card money-main">
              <p className="small muted">Confirmado {long}</p>
              <p className="money-big">{formatMoney(s.confirmedMinor)}</p>
              <p className="small">
                {plural(s.confirmedCount, "pago", "pagos")} confirmados por El
                Banco
              </p>
            </div>
            <div className="card">
              <p className="small muted">Cobros con cita {long}</p>
              <p className="money-mid">{progressText(s)}</p>
              {s.charges > 0 && (
                <div
                  className="meter"
                  role="img"
                  aria-label={`${s.paidCount} de ${s.charges} pagados`}
                >
                  <span
                    style={{ width: `${(s.paidCount / s.charges) * 100}%` }}
                  />
                </div>
              )}
              <dl className="money-split">
                <div>
                  <dt>Pagado</dt>
                  <dd>{formatMoney(s.paidMinor)}</dd>
                </div>
                <div>
                  <dt>Por caer</dt>
                  <dd>
                    {formatMoney(s.waitingMinor)}
                    <span className="muted small">
                      {" "}
                      · {plural(s.waitingCount, "cobro", "cobros")}
                    </span>
                  </dd>
                </div>
                {s.lostCount > 0 && (
                  <div>
                    <dt>Vencido o rechazado</dt>
                    <dd>
                      {formatMoney(s.lostMinor)}
                      <span className="muted small">
                        {" "}
                        · {plural(s.lostCount, "cobro", "cobros")}
                      </span>
                    </dd>
                  </div>
                )}
              </dl>
            </div>
          </div>
          <div className="card">
            <Bars bars={dailyConfirmed(payments, today)} />
          </div>
          <h2 className="section-title">Pagos {long}</h2>
          {list.length === 0 ? (
            <p className="muted small">
              El banco no ha confirmado pagos {long}.
            </p>
          ) : (
            <ul className="list" aria-label={`Pagos ${long}`}>
              {list.map((p) => (
                <li key={p.chargeId} className="list-row static">
                  <span className="time">
                    <span className="small">
                      {formatDateTime(p.verifiedAt)}
                    </span>
                  </span>
                  <span className="who">
                    <Link to={`/cobros/${p.chargeId}`}>
                      <strong>{p.alias}</strong>
                    </Link>
                    {p.concept && <span className="muted">{p.concept}</span>}
                  </span>
                  <span className="amount">{formatMoney(p.amountMinor)}</span>
                </li>
              ))}
            </ul>
          )}
          {data.data?.more && (
            <p className="hint">
              Hay más de 200 movimientos en este rango; los totales cuentan solo
              los primeros 200. Revisa todo en <Link to="/pagos">Pagos</Link>.
            </p>
          )}
          <p className="hint">
            Para el comprobante (CEP) de cada pago, ve a{" "}
            <Link to="/pagos">Pagos</Link>.
          </p>
        </>
      )}
    </section>
  );
}
