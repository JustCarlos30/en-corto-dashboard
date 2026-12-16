// «Avisos»: lo que los pacientes hacen en WhatsApp (patient.alert). Los eventos
// no son un historial guardado: la lista es de esta sesión. Lo que sigue
// pendiente sí se reconstruye por REST (pedidos de cambio de cita por aprobar y
// cobros que no sabemos si llegaron).

import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { unwrap } from "../api/client";
import type { Charge } from "../api/types";
import { useVocab } from "../app/business";
import { useApi } from "../app/context";
import { useResource } from "../app/useResource";
import { RowsSkeleton } from "../components/Skeleton";
import { Empty, ErrorState, PageHeader } from "../components/ui";
import { useAlerts } from "../events/AlertsProvider";
import { useLive } from "../events/EventsProvider";
import { chatDraftPath, describeAlert } from "../lib/alerts";
import { formatDateTime, formatMoney, formatTime } from "../lib/format";

const fmt = { money: formatMoney, when: formatDateTime };

/** Cobros de los avisos de esta sesión, por id (se piden una sola vez). */
function useCharges(ids: string[]): Map<string, Charge> {
  const api = useApi();
  const [found, setFound] = useState<Map<string, Charge>>(new Map());
  const key = ids.join(",");
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` resume `ids`.
  useEffect(() => {
    const missing = ids.filter((id) => !found.has(id));
    if (missing.length === 0) return;
    let cancelled = false;
    for (const id of missing) {
      unwrap(api.GET("/charges/{id}", { params: { path: { id } } }))
        .then((charge) => {
          if (!cancelled)
            setFound((current) => new Map(current).set(id, charge));
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
    };
  }, [api, key]);
  return found;
}

export function Avisos() {
  const v = useVocab();
  const api = useApi();
  const { alerts, markAllRead, dismiss } = useAlerts();
  const charges = useCharges([...new Set(alerts.map((a) => a.chargeId))]);

  // Mientras esta pantalla está abierta, lo que llega ya se ve.
  // biome-ignore lint/correctness/useExhaustiveDependencies: marca al cambiar la lista.
  useEffect(() => {
    markAllRead();
  }, [alerts.length, markAllRead]);

  const pendingPlans = useResource(
    (signal) =>
      unwrap(
        api.GET("/plans", {
          params: { query: { status: "pending", limit: 20 } },
          signal,
        }),
      ),
    [api],
  );
  const unknown = useResource(
    (signal) =>
      unwrap(
        api.GET("/charges", {
          params: { query: { status: "unknown", limit: 10 } },
          signal,
        }),
      ),
    [api],
  );
  const reload = useCallback(() => {
    pendingPlans.reload();
    unknown.reload();
  }, [pendingPlans.reload, unknown.reload]);
  useLive(
    ["plan.created", "plan.updated", "charge.updated", "local.plans"],
    reload,
  );

  const patientPlans =
    pendingPlans.data?.items.filter((p) => p.source === "patient") ?? [];
  const unknownCharges = unknown.data?.items ?? [];
  const loadingNow = pendingPlans.loading || unknown.loading;
  const failedNow = pendingPlans.error ?? unknown.error;

  return (
    <section aria-labelledby="t-avisos">
      <PageHeader title="Avisos" />
      <h2 id="t-avisos" className="sr-only">
        Lo que hacen tus {v.clients}
      </h2>
      <p className="muted lead">
        Lo que tus {v.clients} hacen en WhatsApp: pagar, escribirte o pedir otro
        horario.
      </p>

      <h2 className="section-title">Pendiente ahora</h2>
      {loadingNow ? (
        <RowsSkeleton label="Revisando lo pendiente" rows={2} />
      ) : failedNow && !pendingPlans.data && !unknown.data ? (
        <ErrorState error={failedNow} onRetry={reload} />
      ) : patientPlans.length === 0 && unknownCharges.length === 0 ? (
        <p className="muted small">
          Nada pendiente: no hay cambios de cita por aprobar ni cobros por
          confirmar.
        </p>
      ) : (
        <ul className="alerts" aria-label="Pendiente ahora">
          {patientPlans.map((plan) => (
            <li key={plan.id} className="alert warn">
              <div>
                <p className="strong">Un {v.client} pidió cambiar su cita</p>
                <p className="small">
                  {plan.steps[0]?.summary.replace(/\*/g, "") ?? ""}
                </p>
              </div>
              <Link className="btn small" to="/planes">
                Ver el plan
              </Link>
            </li>
          ))}
          {unknownCharges.map((c) => (
            <li key={c.id} className="alert warn">
              <div>
                <p className="strong">No sabemos si llegó el cobro</p>
                <p className="small">
                  {c.patient.alias} · {formatDateTime(c.appointmentAt)}. No lo
                  repitas hasta revisarlo.
                </p>
              </div>
              <Link className="btn small" to={`/cobros/${c.id}`}>
                Ver la cita
              </Link>
            </li>
          ))}
        </ul>
      )}

      <h2 className="section-title">Desde que abriste esta ventana</h2>
      {alerts.length === 0 ? (
        <Empty title="Todavía no ha pasado nada.">
          Cuando un {v.client} pague, te escriba o pida cambiar su cita, aparece
          aquí al momento. Estos avisos no se guardan: si recargas o cierras la
          ventana se borran (lo que sigue pendiente lo ves arriba).
        </Empty>
      ) : (
        <ul className="alerts" aria-label="Avisos de esta sesión">
          {alerts.map((alert) => {
            const charge = charges.get(alert.chargeId);
            const view = describeAlert(alert, charge, fmt, v.client);
            return (
              <li key={alert.key} className={`alert ${view.tone}`}>
                <div>
                  <p className="strong">{view.title}</p>
                  <p className="small">{view.detail}</p>
                  <p className="muted small">{formatTime(alert.at)}</p>
                </div>
                <div className="row wrap">
                  <Link className="btn small" to={view.to}>
                    {view.toLabel}
                  </Link>
                  {view.canWrite && charge?.patient.id && (
                    <Link
                      className="btn small"
                      to={`/nuevo?tipo=mensaje&paciente=${charge.patient.id}`}
                    >
                      Escribirle
                    </Link>
                  )}
                  {view.quick?.map((q) => (
                    <Link
                      key={q.text}
                      className="btn small"
                      to={chatDraftPath(q.text)}
                      title="Deja el mensaje escrito en el chat; tú lo mandas"
                    >
                      {q.label}
                    </Link>
                  ))}
                  <button
                    className="btn ghost small"
                    type="button"
                    aria-label={`Quitar aviso: ${view.title}`}
                    onClick={() => dismiss(alert.key)}
                  >
                    Quitar
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
