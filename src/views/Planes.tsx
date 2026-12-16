import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router";
import { ApiError, errorMessage, unwrap } from "../api/client";
import type { Plan, PlanStep } from "../api/types";
import { useVocab } from "../app/business";
import { useApi } from "../app/context";
import { useResource } from "../app/useResource";
import { AgentTag } from "../components/AgentAvatar";
import {
  PickBox,
  Process,
  ProcessFold,
  ProcessRow,
  Working,
} from "../components/Process";
import { CardsSkeleton } from "../components/Skeleton";
import { ConfirmAction, Empty, ErrorState, PageHeader } from "../components/ui";
import { useEvents, useLive } from "../events/EventsProvider";
import { AGENT_FOR_MISSING, agentForStep } from "../lib/agents";
import { formatDateTime, relativeMinutes } from "../lib/format";
import {
  approvalBody,
  isPlanOpen,
  type Selection,
  selectAll,
} from "../lib/planSelection";
import {
  FOLD_FROM,
  groupNote,
  groupSteps,
  groupTone,
  stepCount,
  stepNote,
  stepTone,
} from "../lib/process";
import { pollUntil } from "../lib/settle";

const PLAN_STATUS: Record<Plan["status"], string> = {
  pending: "Por aprobar",
  done: "Aprobado",
  rejected: "Rechazado",
  expired: "Venció",
};

/** El servidor escribe el resumen con *negritas* de chat. */
const clean = (text: string) => text.replace(/\*/g, "").replace(/^💸\s*/u, "");

/** Elegir pasos por aprobar: cuáles están marcados y cómo cambiarlos. */
interface Pick {
  selected: Selection;
  set: (ns: readonly number[], on: boolean) => void;
}

function StepRow({
  step,
  status,
  running,
  pick,
  child,
}: {
  step: PlanStep;
  status: Plan["status"];
  running: boolean;
  pick?: Pick;
  /** Dentro de un grupo abierto: sin la cara del agente. */
  child?: boolean;
}) {
  const tone = stepTone(step, status, running);
  const note = stepNote(step, status, running);
  // «Programado para HH:MM» ya va en la nota: no se repite como resultado.
  const result =
    step.result && !/^Programado para/.test(step.result)
      ? clean(step.result)
      : null;
  const warn = result?.includes("⚠️");
  const summary = clean(step.summary);
  return (
    <ProcessRow
      agent={child ? undefined : agentForStep(step).id}
      text={summary}
      note={note}
      tone={tone}
      right={
        pick && step.state === "pending" ? (
          <PickBox
            checked={pick.selected.has(step.n)}
            onToggle={() => pick.set([step.n], !pick.selected.has(step.n))}
            label={summary}
          />
        ) : undefined
      }
    >
      {result &&
        (warn || step.state === "failed" || !note ? (
          // Un aviso, por qué no se hizo o lo único que hay que decir: a la vista.
          <span
            className={warn ? "step-result warn" : "proc-note"}
            role={warn ? "note" : undefined}
          >
            {result}
          </span>
        ) : (
          // El paso ya dice en qué va hoy; lo que se escribió al ejecutarlo
          // («te aviso cuando caiga») queda a un toque.
          <details className="step-detail">
            <summary>Ver detalle</summary>
            <span className="proc-note">{result}</span>
            {step.chargeState?.chargeId && (
              <Link to={`/cobros/${step.chargeState.chargeId}`}>
                Ver el registro de esta cita
              </Link>
            )}
          </details>
        ))}
    </ProcessRow>
  );
}

/**
 * Los pasos de un plan como proceso: quién hace cada uno y en qué va. Cuatro o
 * más pasos seguidos del mismo tipo se pliegan en un renglón («12 cobros CoDi»)
 * que se abre para verlos uno por uno.
 */
export function PlanSteps({
  plan,
  running = false,
  pick,
}: {
  plan: Plan;
  /** Ya se aprobó y el worker lo está ejecutando. */
  running?: boolean;
  pick?: Pick;
}) {
  return (
    <Process label="Pasos">
      {groupSteps(plan.steps).map((g) => {
        if (g.steps.length < FOLD_FROM)
          return g.steps.map((st) => (
            <StepRow
              key={st.n}
              step={st}
              status={plan.status}
              running={running}
              pick={pick}
            />
          ));
        const open = g.steps
          .filter((st) => st.state === "pending")
          .map((st) => st.n);
        const chosen = pick ? open.filter((n) => pick.selected.has(n)) : [];
        const title = stepCount(g.kind, g.steps.length);
        return (
          <ProcessFold
            key={g.key}
            agent={g.agent}
            title={title}
            tone={groupTone(
              g.steps.map((st) => stepTone(st, plan.status, running)),
            )}
            note={groupNote(
              g.steps.map((st) => stepNote(st, plan.status, running)),
            )}
            right={
              pick && open.length > 0 ? (
                <PickBox
                  checked={chosen.length === open.length}
                  partial={chosen.length > 0 && chosen.length < open.length}
                  onToggle={() => pick.set(open, chosen.length !== open.length)}
                  label={`${title}: todos`}
                />
              ) : undefined
            }
          >
            {g.steps.map((st) => (
              <StepRow
                key={st.n}
                step={st}
                status={plan.status}
                running={running}
                pick={pick}
                child
              />
            ))}
          </ProcessFold>
        );
      })}
    </Process>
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
  const v = useVocab();
  const api = useApi();
  const now = useNow();
  const [selection, setSelection] = useState<Selection>(() => selectAll(plan));
  const [busy, setBusy] = useState<"approve" | "reject" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const open = !running && isPlanOpen(plan, now);
  const pending = plan.steps.filter((st) => st.state === "pending").length;
  const chosen = approvalBody(plan, "selected", selection)?.steps?.length ?? 0;
  const all = chosen === pending;

  async function approve() {
    const body = approvalBody(plan, all ? "all" : "selected", selection);
    if (!body) return;
    setBusy("approve");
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
            ? `Un ${v.client} pide cambiar su cita`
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
          Lo pidió tu {v.client} por WhatsApp. Si lo apruebas, la cita cambia.
          Si lo rechazas o vence, la cita sigue igual y tu {v.client} lo sabe.
        </p>
      )}
      <fieldset className="steps" disabled={!open || busy !== null}>
        <legend className="sr-only">Pasos del plan</legend>
        <PlanSteps
          plan={plan}
          running={running}
          pick={
            open
              ? {
                  selected: selection,
                  set: (ns, on) =>
                    setSelection((sel) => {
                      const next = new Set(sel);
                      for (const n of ns) on ? next.add(n) : next.delete(n);
                      return next;
                    }),
                }
              : undefined
          }
        />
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
        <Working
          agent="encorto"
          text="Aprobado. Te aviso aquí en cuanto termine."
        />
      )}
      {open && (
        <div className="row wrap">
          <button
            className="btn primary"
            type="button"
            disabled={busy !== null || chosen === 0}
            onClick={approve}
          >
            {busy === "approve"
              ? "Aprobando…"
              : all
                ? "Aprobar todo"
                : chosen === 0
                  ? "Elige qué aprobar"
                  : `Aprobar ${chosen} de ${pending}`}
          </button>
          {busy === "approve" ? null : (
            // Como en la app: rechazar pide confirmar (no se hace ningún paso).
            <ConfirmAction
              className="btn ghost danger"
              label="Rechazar"
              prompt="¿Rechazarlo? No se hace ningún paso."
              confirmLabel="Sí, rechazar"
              busyLabel="Rechazando…"
              onConfirm={reject}
            />
          )}
        </div>
      )}
      <p className="muted small">Propuesto {formatDateTime(plan.createdAt)}</p>
    </article>
  );
}

export function Planes() {
  const v = useVocab();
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

  // Un cobro que cambia (pagó, confirmó, se canceló) cambia su paso.
  useLive(
    ["charge.updated", "payment.verified"],
    useCallback(() => plans.reload(), [plans.reload]),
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
        Nada que mueva dinero o le escriba a un {v.client} sale sin tu
        aprobación. Revisa los pasos y aprueba todos o solo algunos. Puede haber
        varios planes a la vez: el tuyo y los cambios de cita que piden tus{" "}
        {v.clients}.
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
          <PlanSteps plan={finished} />
        </div>
      )}

      {plans.loading ? (
        <CardsSkeleton label="Cargando lo que está por aprobar" count={2} />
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
