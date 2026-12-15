import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "react-router";
import { errorMessage, unwrap } from "../api/client";
import type { Plan, PlanStep } from "../api/types";
import { useApi } from "../app/context";
import { useResource } from "../app/useResource";
import { Empty, ErrorState, Loading, PageHeader } from "../components/ui";
import { useEvents, useLive } from "../events/EventsProvider";
import { formatDateTime, relativeMinutes } from "../lib/format";
import {
  approvalBody,
  isPlanOpen,
  type Selection,
  selectAll,
  toggleStep,
} from "../lib/planSelection";
import { pollUntil } from "../lib/settle";

const KIND: Record<PlanStep["kind"], string> = {
  charge: "Cobro",
  chargeNew: "Cobro nuevo",
  move: "Mover cita",
  remind: "Recordatorio",
  attendance: "Asistencia",
  patient: "Paciente",
  remember: "Recordar",
  event: "Calendario",
};

const STEP_STATE: Record<PlanStep["state"], string> = {
  pending: "Por aprobar",
  done: "Hecho",
  failed: "Falló",
  skipped: "No se hizo",
};

const PLAN_STATUS: Record<Plan["status"], string> = {
  pending: "Pendiente",
  done: "Aprobado",
  rejected: "Descartado",
  expired: "Venció",
};

function StepBody({ step }: { step: PlanStep }) {
  return (
    <span className="step-body">
      <span className="muted small">
        {step.n}. {KIND[step.kind]}
        {step.state !== "pending" && ` · ${STEP_STATE[step.state]}`}
      </span>
      {/* El servidor escribe el resumen con *negritas* de chat. */}
      <span>{step.summary.replace(/\*/g, "")}</span>
      {step.result && <span className="muted small">{step.result}</span>}
    </span>
  );
}

function useNow(intervalMs = 15_000): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}

export function PlanCard({
  plan,
  onDone,
  running = false,
}: {
  plan: Plan;
  onDone: (plan: Plan | null) => void;
  /** Aprobado; el worker sigue ejecutando hasta `plan.updated`. */
  running?: boolean;
}) {
  const api = useApi();
  const now = useNow();
  const [selection, setSelection] = useState<Selection>(() => selectAll(plan));
  const [busy, setBusy] = useState<"all" | "selected" | "reject" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const open = !running && isPlanOpen(plan, now);
  const selectedBody = approvalBody(plan, "selected", selection);

  async function approve(mode: "all" | "selected") {
    const body = approvalBody(plan, mode, selection);
    if (!body) return;
    setBusy(mode);
    setError(null);
    try {
      const result = await unwrap(
        api.POST("/plans/{id}/approve", {
          params: { path: { id: plan.id } },
          body,
        }),
      );
      onDone(result.plan);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(null);
    }
  }

  async function reject() {
    setBusy("reject");
    setError(null);
    try {
      await unwrap(
        api.POST("/plans/{id}/reject", { params: { path: { id: plan.id } } }),
      );
      onDone(null);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(null);
    }
  }

  const titleId = `plan-${plan.id}`;
  return (
    <article className="card plan" aria-labelledby={titleId}>
      <header className="plan-hdr">
        <h2 id={titleId}>
          {plan.source === "patient"
            ? "Pedido de paciente"
            : plan.source === "app"
              ? "Plan desde la app"
              : "Plan del asistente"}
        </h2>
        <span className={open ? "badge warn" : "badge muted"}>
          {running
            ? "Ejecutando…"
            : open
              ? `Vence ${relativeMinutes(plan.expiresAt, now)}`
              : PLAN_STATUS[
                  plan.status === "pending" ? "expired" : plan.status
                ]}
        </span>
      </header>
      <fieldset className="steps" disabled={!open || busy !== null}>
        <legend className="sr-only">Pasos del plan</legend>
        {plan.steps.map((step) => {
          const selectable = open && step.state === "pending";
          return selectable ? (
            <label key={step.n} className="step">
              <input
                type="checkbox"
                checked={selection.has(step.n)}
                onChange={() =>
                  setSelection((s) => toggleStep(s, plan, step.n))
                }
              />
              <StepBody step={step} />
            </label>
          ) : (
            <div key={step.n} className="step static">
              <span className="step-n" aria-hidden="true">
                {step.n}
              </span>
              <StepBody step={step} />
            </div>
          );
        })}
      </fieldset>
      {plan.missing && plan.missing.length > 0 && (
        <div className="missing">
          <p className="small strong">Me falta para cobrar</p>
          <ul>
            {plan.missing.map((m) => (
              <li key={m.query} className="small">
                <strong>{m.query}</strong>: {m.reason}
              </li>
            ))}
          </ul>
        </div>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {running && (
        <p className="notice" role="status">
          Aprobado. Lo estoy haciendo; el resultado aparece aquí en cuanto
          termine.
        </p>
      )}
      {open && (
        <div className="row wrap">
          <button
            className="btn primary"
            type="button"
            disabled={busy !== null}
            onClick={() => approve("all")}
          >
            {busy === "all" ? "Aprobando…" : "Aprobar todo"}
          </button>
          <button
            className="btn"
            type="button"
            disabled={busy !== null || !selectedBody}
            onClick={() => approve("selected")}
          >
            {busy === "selected"
              ? "Aprobando…"
              : `Aprobar seleccionados (${selectedBody?.steps?.length ?? 0})`}
          </button>
          <button
            className="btn ghost danger"
            type="button"
            disabled={busy !== null}
            onClick={reject}
          >
            {busy === "reject" ? "Descartando…" : "Rechazar"}
          </button>
        </div>
      )}
      <p className="muted small">Propuesto {formatDateTime(plan.createdAt)}</p>
    </article>
  );
}

export function Planes() {
  const api = useApi();
  const { emit } = useEvents();
  const justProposed = Boolean(
    (useLocation().state as { nuevo?: string } | null)?.nuevo,
  );
  const [tab, setTab] = useState<"pending" | "history">("pending");
  const [finished, setFinished] = useState<Plan | null>(null);
  const plans = useResource(
    async (signal) => {
      if (tab === "pending")
        return unwrap(
          api.GET("/plans", {
            params: { query: { status: "pending" } },
            signal,
          }),
        );
      const page = await unwrap(
        api.GET("/plans", { params: { query: { limit: 50 } }, signal }),
      );
      return {
        ...page,
        items: page.items.filter((p) => p.status !== "pending"),
      };
    },
    [api, tab],
  );
  /** Aprobados que el worker todavía ejecuta (siguen `pending`). */
  const [running, setRunning] = useState<Map<string, Plan>>(new Map());
  const polls = useRef(new Map<string, AbortController>());
  useEffect(() => {
    const map = polls.current;
    return () => {
      for (const c of map.values()) c.abort();
    };
  }, []);

  const fetchPlan = useCallback(
    (id: string) =>
      unwrap(api.GET("/plans/{id}", { params: { path: { id } } })),
    [api],
  );

  const settle = useCallback(
    (plan: Plan) => {
      polls.current.get(plan.id)?.abort();
      polls.current.delete(plan.id);
      setRunning((m) => {
        if (!m.has(plan.id)) return m;
        const next = new Map(m);
        next.delete(plan.id);
        return next;
      });
      setFinished(plan.status === "done" ? plan : null);
      plans.reload();
      emit({ type: "local.plans" });
    },
    [plans.reload, emit],
  );

  useLive(
    ["plan.created", "plan.updated"],
    useCallback(
      (signal) => {
        plans.reload();
        if (
          signal.type === "plan.updated" &&
          "planId" in signal.data &&
          "status" in signal.data &&
          signal.data.status !== "pending" &&
          running.has(signal.data.planId)
        ) {
          void fetchPlan(signal.data.planId).then(settle, () => {});
        }
      },
      [plans.reload, running, fetchPlan, settle],
    ),
  );

  const onDone = (plan: Plan | null) => {
    if (plan?.status === "pending") {
      // El api no alcanzó a ver el resultado: llega por plan.updated.
      setRunning((m) => new Map(m).set(plan.id, plan));
      const ctl = new AbortController();
      polls.current.set(plan.id, ctl);
      void pollUntil(
        () => fetchPlan(plan.id),
        (p) => p.status !== "pending",
        { signal: ctl.signal, intervalMs: 3000, timeoutMs: 60_000 },
      ).then(({ value }) => {
        if (!ctl.signal.aborted) settle(value ?? plan);
      });
      return;
    }
    setFinished(plan);
    plans.reload();
    emit({ type: "local.plans" });
  };

  return (
    <section>
      <PageHeader title="Planes" />
      <p className="muted lead">
        Nada que mueva dinero o le escriba a un paciente sale sin tu aprobación.
        Revisa los pasos y aprueba todos o solo algunos.
      </p>
      <div className="tabs" role="group" aria-label="Qué planes ver">
        <button
          type="button"
          aria-pressed={tab === "pending"}
          onClick={() => setTab("pending")}
        >
          Por aprobar
        </button>
        <button
          type="button"
          aria-pressed={tab === "history"}
          onClick={() => setTab("history")}
        >
          Historial
        </button>
      </div>

      {justProposed && tab === "pending" && !finished && (
        <p className="notice" role="status">
          Plan listo. Revisa los pasos y apruébalo: no se manda nada sin tu sí.
        </p>
      )}
      {finished && tab === "pending" && (
        <div className="card result" role="status">
          <p className="strong">Plan aprobado</p>
          <ul>
            {finished.steps.map((s) => (
              <li key={s.n} className="small">
                {s.n}. {STEP_STATE[s.state]}
                {s.result ? ` · ${s.result}` : ""}
              </li>
            ))}
          </ul>
        </div>
      )}

      {plans.loading ? (
        <Loading label="Cargando planes" />
      ) : plans.error && !plans.data ? (
        <ErrorState error={plans.error} onRetry={plans.reload} />
      ) : plans.data?.items.length === 0 ? (
        <Empty
          title={
            tab === "pending"
              ? "No hay planes por aprobar."
              : "Todavía no hay planes anteriores."
          }
        >
          {tab === "pending" &&
            "Cuando le pidas algo al asistente o prepares algo con «Nuevo», el plan llega aquí antes de hacer nada."}
        </Empty>
      ) : (
        <div className="stack">
          {plans.data?.items.map((plan) => (
            <PlanCard
              key={plan.id}
              plan={running.get(plan.id) ?? plan}
              running={running.has(plan.id)}
              onDone={onDone}
            />
          ))}
        </div>
      )}
    </section>
  );
}
