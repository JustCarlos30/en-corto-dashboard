// «Actividad del equipo»: se abre tocando al equipo arriba del chat. Cada
// plan con sus pasos (cada paso con el agente que lo propuso y cómo quedó) y
// cada pago que confirmó El Banco, lo más reciente primero. Sale de /plans y
// /payments: el backend no tiene un historial de tareas aparte (lib/team.ts).
import { useCallback, useMemo, useState } from "react";
import { Link } from "react-router";
import { unwrap } from "../api/client";
import type { Payment, Plan } from "../api/types";
import { useApi } from "../app/context";
import { useResource } from "../app/useResource";
import { AgentAvatar } from "../components/AgentAvatar";
import { CardsSkeleton } from "../components/Skeleton";
import { Empty, ErrorState, PageHeader } from "../components/ui";
import { useLive } from "../events/EventsProvider";
import { AGENTS, type AgentId } from "../lib/agents";
import { formatDateTime, shiftDay, todayMx } from "../lib/format";
import {
  doneByAgent,
  type HistoryStatus,
  historyFor,
  TEAM_ORDER,
  teamHistory,
} from "../lib/team";

const TONE: Record<HistoryStatus, string> = {
  done: "ok-soft",
  pending: "warn",
  rejected: "muted",
  failed: "bad",
  off: "muted",
};

/** Hasta dónde se lee: 100 planes y los pagos de los últimos 90 días. */
const PLAN_LIMIT = 100;
const PAY_DAYS = 90;

export function Historial() {
  const api = useApi();
  const [agent, setAgent] = useState<AgentId | null>(null);
  const data = useResource(
    async (
      signal,
    ): Promise<{ plans: Plan[]; payments: Payment[]; more: boolean }> => {
      const today = todayMx();
      const [plans, payments] = await Promise.all([
        unwrap(
          api.GET("/plans", {
            params: { query: { limit: PLAN_LIMIT } },
            signal,
          }),
        ),
        unwrap(
          api.GET("/payments", {
            params: {
              query: {
                from: shiftDay(today, -PAY_DAYS),
                to: today,
                limit: 100,
              },
            },
            signal,
          }),
        ),
      ]);
      return {
        plans: plans.items,
        payments: payments.items,
        more: Boolean(plans.nextCursor || payments.nextCursor),
      };
    },
    [api],
  );
  useLive(
    [
      "plan.created",
      "plan.updated",
      "charge.updated",
      "payment.verified",
      "local.plans",
    ],
    useCallback(() => data.reload(), [data.reload]),
  );

  const history = useMemo(
    () => teamHistory(data.data?.plans ?? [], data.data?.payments ?? []),
    [data.data],
  );
  const counts = doneByAgent(history);
  const shown = historyFor(history, agent);

  return (
    <section aria-labelledby="t-historial">
      <PageHeader title="Actividad del equipo" />
      <h2 id="t-historial" className="sr-only">
        Tareas de tu equipo, lo más reciente primero
      </h2>
      <p className="muted lead">
        Cada propuesta con sus pasos y cómo quedó, y cada pago que confirmó El
        Banco. Lo más reciente primero.
      </p>
      <div className="agent-filter" role="group" aria-label="Ver por agente">
        <button
          type="button"
          className="chip"
          aria-pressed={agent === null}
          onClick={() => setAgent(null)}
        >
          Todo el equipo
        </button>
        {TEAM_ORDER.map((id) => (
          <button
            key={id}
            type="button"
            className="chip"
            aria-pressed={agent === id}
            onClick={() => setAgent(agent === id ? null : id)}
          >
            <AgentAvatar agent={id} size={18} />
            {AGENTS[id].name}
            <span className="muted small">{counts[id] ?? 0}</span>
            <span className="sr-only"> tareas hechas</span>
          </button>
        ))}
      </div>

      {data.loading ? (
        <CardsSkeleton
          label="Cargando lo que ha hecho tu equipo"
          lines={2}
          avatars
        />
      ) : data.error && !data.data ? (
        <ErrorState error={data.error} onRetry={data.reload} />
      ) : shown.length === 0 ? (
        <Empty
          title={
            agent
              ? `${AGENTS[agent].name} todavía no tiene tareas.`
              : "Tu equipo todavía no ha hecho nada."
          }
        >
          Cuando le pidas algo en el chat, aquí queda cada paso con quién lo
          propuso y cómo terminó.
        </Empty>
      ) : (
        <ol className="history" aria-label="Historial del equipo">
          {shown.map((e) => (
            <li key={e.key} className="card history-entry">
              <header className="history-hdr">
                <h3>{e.title}</h3>
                <span className="muted small">{formatDateTime(e.at)}</span>
              </header>
              <ul className="history-tasks">
                {e.tasks.map((t) => (
                  <li key={t.key} className="history-task">
                    <AgentAvatar agent={t.agent} size={28} />
                    <div>
                      <p className="small strong">{AGENTS[t.agent].name}</p>
                      <p>{t.text}</p>
                      {t.result && t.result !== t.text && (
                        <p className="muted small">{t.result}</p>
                      )}
                    </div>
                    <span className={`badge ${TONE[t.status]}`}>{t.label}</span>
                  </li>
                ))}
              </ul>
              {e.kind === "payment" && e.chargeId ? (
                <Link className="small" to={`/cobros/${e.chargeId}`}>
                  Ver el cobro
                </Link>
              ) : e.tasks.some((t) => t.status === "pending") ? (
                <Link className="small" to="/planes">
                  Revisar en Por aprobar
                </Link>
              ) : null}
            </li>
          ))}
        </ol>
      )}
      {data.data?.more && (
        <p className="hint">
          Se muestran las últimas {PLAN_LIMIT} propuestas y los pagos de los
          últimos {PAY_DAYS} días.
        </p>
      )}
      <p className="hint">
        La hora de cada tarea es la de su propuesta: el servidor no guarda la
        hora de cada paso.
      </p>
    </section>
  );
}
