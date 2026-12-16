// El Feed: todo lo que cae, en una sola lista. Pagos confirmados («¡Ya
// cayó!»), cobros enviados, vencidos o rechazados, recordatorios mandados,
// pedidos de pacientes y los avisos de WhatsApp de esta sesión. Ver lib/feed.ts.

import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import { unwrap } from "../api/client";
import type { Charge } from "../api/types";
import { useVocab } from "../app/business";
import { useApi } from "../app/context";
import { useResource } from "../app/useResource";
import { AgentAvatar } from "../components/AgentAvatar";
import { FeedSkeleton } from "../components/Skeleton";
import { Empty, ErrorState, PageHeader } from "../components/ui";
import { useAlerts } from "../events/AlertsProvider";
import { useLive } from "../events/EventsProvider";
import { AGENTS } from "../lib/agents";
import {
  buildFeed,
  type FeedFilter,
  feedFilters,
  filterFeed,
} from "../lib/feed";
import { formatDateTime, shiftDay, todayMx } from "../lib/format";

/** Cuántos días hacia atrás lee el Feed. */
export const FEED_DAYS = 30;

const TONE_LABEL = {
  ok: "Bien",
  wait: "En espera",
  bad: "Atención",
  off: "Aviso",
} as const;

export function Feed() {
  const v = useVocab();
  const api = useApi();
  const { alerts, markAllRead } = useAlerts();
  const [filter, setFilter] = useState<FeedFilter>("todo");
  const data = useResource(
    async (signal) => {
      const today = todayMx();
      const range = {
        from: shiftDay(today, -FEED_DAYS),
        to: shiftDay(today, 1),
      };
      const [payments, charges, plans] = await Promise.all([
        unwrap(
          api.GET("/payments", {
            params: { query: { ...range, limit: 200 } },
            signal,
          }),
        ),
        unwrap(
          api.GET("/charges", {
            params: { query: { ...range, limit: 200 } },
            signal,
          }),
        ),
        unwrap(api.GET("/plans", { params: { query: { limit: 50 } }, signal })),
      ]);
      return {
        payments: payments.items,
        charges: charges.items as Charge[],
        plans: plans.items,
      };
    },
    [api],
  );
  useLive(
    [
      "payment.verified",
      "charge.updated",
      "plan.created",
      "plan.updated",
      "local.plans",
    ],
    useCallback(() => data.reload(), [data.reload]),
  );

  // Mientras el Feed está abierto, los avisos que llegan ya se ven.
  // biome-ignore lint/correctness/useExhaustiveDependencies: marca al cambiar la lista.
  useEffect(() => {
    markAllRead();
  }, [alerts.length, markAllRead]);

  const items = useMemo(
    () =>
      buildFeed({
        payments: data.data?.payments ?? [],
        charges: data.data?.charges ?? [],
        plans: data.data?.plans ?? [],
        alerts,
        now: Date.now(),
        when: formatDateTime,
        client: v.client,
      }),
    [data.data, alerts, v.client],
  );
  const shown = filterFeed(items, filter);

  return (
    <section aria-labelledby="t-feed">
      <PageHeader title="Feed" />
      <h2 id="t-feed" className="sr-only">
        Todo lo que ha caído
      </h2>
      <p className="muted lead">
        Todo lo que cae, en un solo lugar: pagos que confirmó el banco, cobros,
        recordatorios y lo que tus {v.clients} hacen en WhatsApp.
      </p>
      <div className="tabs" role="group" aria-label="Qué ver">
        {feedFilters(v).map((f) => (
          <button
            key={f.value}
            type="button"
            aria-pressed={filter === f.value}
            onClick={() => setFilter(f.value)}
          >
            {f.label}
          </button>
        ))}
      </div>
      {data.loading ? (
        <FeedSkeleton label="Cargando el Feed" />
      ) : data.error && !data.data ? (
        <ErrorState error={data.error} onRetry={data.reload} />
      ) : shown.length === 0 ? (
        <Empty
          title={
            filter === "todo"
              ? "Todavía no ha caído nada."
              : "Nada de esto todavía."
          }
        >
          Cuando tu equipo mande un cobro o un recordatorio, o el banco confirme
          un pago, aparece aquí.
        </Empty>
      ) : (
        <ol className="feed" aria-label="Lo que ha caído">
          {shown.map((i) => (
            <li
              key={i.id}
              className={`feed-item ${i.tone}${i.unseen ? " unseen" : ""}`}
            >
              <AgentAvatar
                agent={i.agent}
                size={30}
                face={i.kind === "paid" ? "yacayo" : undefined}
              />
              <div className="feed-body">
                <p className="feed-title">
                  <Link to={i.to}>{i.title}</Link>
                  <span className="sr-only"> · {TONE_LABEL[i.tone]}</span>
                </p>
                <p className="small">{i.text}</p>
                <p className="muted small">
                  {AGENTS[i.agent].name} · {formatDateTime(i.at)}
                </p>
              </div>
            </li>
          ))}
        </ol>
      )}
      <p className="hint">
        Se leen los últimos {FEED_DAYS} días. Los avisos de WhatsApp solo se ven
        mientras esta ventana está abierta: el servidor no los guarda (lo
        pendiente sí, en <Link to="/avisos">Avisos</Link>).
      </p>
    </section>
  );
}
