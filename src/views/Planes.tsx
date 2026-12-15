import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "react-router";
import { ApiError, errorMessage, unwrap } from "../api/client";
import type { Plan, PlanStep } from "../api/types";
import { useApi } from "../app/context";
import { useResource } from "../app/useResource";
import { AgentTag } from "../components/AgentAvatar";
import { Empty, ErrorState, Loading, PageHeader } from "../components/ui";
import { useEvents, useLive } from "../events/EventsProvider";
import { AGENT_FOR_MISSING, agentForStep } from "../lib/agents";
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
  message: "Mensaje",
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

/** Un cobro «hecho» solo quedó mandado: el dinero cuenta cuando el banco confirma. */
function stepStateLabel(step: PlanStep): string {
  if (
    step.state === "done" &&
    (step.kind === "charge" || step.kind === "chargeNew")
  )
    return "Mandado, esperando al banco";
  return STEP_STATE[step.state];
}

/** Lo que el worker avisó: «⚠️ …» se resalta (se hizo a medias o no se hizo). */
function StepResult({ step }: { step: PlanStep }) {
  if (!step.result) return null;
  const text = step.result.replace(/\*/g, "");
  const warn = text.includes("⚠️");
  return (
    <span
      className={warn ? "step-result warn" : "muted small"}
      role={warn ? "note" : undefined}
    >
      {text}
    </span>
  );
}

function StepBody({ step }: { step: PlanStep }) {
  const agent = agentForStep(step);
  return (
    <span className="step-body">
      <span className="step-meta">
        <span className="muted small">
          {step.n}. {KIND[step.kind]}
          {step.state !== "pending" && ` · ${stepStateLabel(step)}`}
        </span>
        <span className="sr-only">
          {step.state === "pending" ? "Lo propone" : "Lo propuso"}
        </span>
        <AgentTag agent={agent.id} />
      </span>
      {/* El servidor escribe el resumen con *negritas* de chat. */}
      <span>{step.summary.replace(/\*/g, "").replace(/^💸\s*/u, "")}</span>
      <StepResult step={step} />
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
  onStale,
  running = false,
}: {
  plan: Plan;
  onDone: (plan: Plan | null) => void;
  /** 409: venció, ya se decidió o lo reemplazó otro; hay que recargar. */
  onStale?: () => void;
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
      setError(staleOr(cause));
    } finally {
      setBusy(null);
    }
  }

  /** 409 = el plan ya no está pendiente: se dice y se recarga la lista. */
  function staleOr(cause: unknown): string {
    if (cause instanceof ApiError && cause.status === 409) {
      onStale?.();
      return "Este plan ya no se puede decidir: venció, ya se decidió o lo reemplazó uno nuevo. Actualicé la lista.";
    }
    return errorMessage(cause);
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
      setError(staleOr(cause));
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
            ? "Un paciente pide cambiar su cita"
            : plan.source === "app"
              ? "Lo que pediste tú"
              : "Tu equipo propone"}
        </h2>
        <span className={open ? "badge warn" : "badge muted"}>
          {running
            ? "Ejecutando…"
            : open
              ? `Vence ${relativeMinutes(plan.expiresAt, now)}`
              : plan.status === "expired" &&
                  new Date(plan.expiresAt).getTime() > now
                ? "Reemplazado por un plan nuevo"
                : PLAN_STATUS[
                    plan.status === "pending" ? "expired" : plan.status
                  ]}
        </span>
      </header>
      {plan.source === "patient" && (
        <p className="muted small">
          Lo pidió el paciente por WhatsApp. Si lo apruebas, la cita cambia. Si
          lo rechazas o vence, la cita sigue igual y el paciente lo sabe.
        </p>
      )}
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
          <p className="small strong">
            Qué falta para seguir <AgentTag agent={AGENT_FOR_MISSING} />
          </p>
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
      <PageHeader title="Por aprobar" />
      <p className="muted lead">
        Nada que mueva dinero o le escriba a un paciente sale sin tu aprobación.
        Revisa los pasos y aprueba todos o solo algunos. Puede haber varios
        planes a la vez: el tuyo y los cambios de cita que piden tus pacientes.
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
              <li
                key={s.n}
                className={
                  s.result?.includes("⚠️") ? "small step-result warn" : "small"
                }
              >
                {s.n}. {STEP_STATE[s.state]}
                {s.result ? ` · ${s.result.replace(/\*/g, "")}` : ""}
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
              ? "No hay nada por aprobar."
              : "Todavía no hay nada anterior."
          }
        >
          {tab === "pending" &&
            "Cuando le pidas algo a tu equipo o prepares algo con «Nuevo», te lo propone aquí antes de hacer nada."}
        </Empty>
      ) : (
        <div className="stack">
          {plans.data?.items.map((plan) => (
            <PlanCard
              key={plan.id}
              plan={running.get(plan.id) ?? plan}
              running={running.has(plan.id)}
              onDone={onDone}
              onStale={plans.reload}
            />
          ))}
        </div>
      )}
    </section>
  );
}
