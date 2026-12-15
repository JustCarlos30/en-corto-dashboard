// La tarjeta «Primeros pasos» del chat (el modelo está en lib/firstSteps.ts,
// el mismo de la app móvil). Se puede plegar a una línea o cerrar; eso se
// recuerda en este navegador. El avance no: sale siempre del servidor.
import { useState } from "react";
import { Link } from "react-router";
import {
  type Checklist,
  cardMode,
  type FirstStep,
  type FirstStepsPrefs,
  parsePrefs,
  prefsKey,
} from "../lib/firstSteps";
import { AgentAvatar } from "./AgentAvatar";

function readPrefs(key: string): FirstStepsPrefs {
  try {
    return parsePrefs(localStorage.getItem(key));
  } catch {
    return parsePrefs(null);
  }
}

function writePrefs(key: string, prefs: FirstStepsPrefs) {
  try {
    localStorage.setItem(key, JSON.stringify(prefs));
  } catch {
    // sin almacenamiento: vale para esta pestaña
  }
}

const STATE_LABEL: Record<FirstStep["state"], string> = {
  done: "Hecho",
  todo: "Pendiente",
  waiting: "En revisión del banco",
  unknown: "Revisando",
};

function StepMark({ state }: { state: FirstStep["state"] }) {
  return (
    <span className={`fs-mark ${state}`} aria-hidden="true">
      {state === "done" ? (
        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
          <path
            d="M2.5 6.2 5 8.6l4.6-5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      ) : null}
    </span>
  );
}

export function FirstStepsCard({
  list,
  operatorId,
  onDraft,
}: {
  list: Checklist;
  operatorId: string;
  /** Deja un mensaje escrito en el chat (ella lo manda). */
  onDraft: (text: string) => void;
}) {
  const key = prefsKey(operatorId);
  const [prefs, setPrefs] = useState(() => readPrefs(key));
  const mode = cardMode(list, prefs);
  if (mode === "hidden") return null;

  function save(next: FirstStepsPrefs) {
    setPrefs(next);
    writePrefs(key, next);
  }

  const progress = `${list.done} de ${list.total}`;
  if (mode === "collapsed")
    return (
      <section className="fs fs-collapsed" aria-label="Primeros pasos">
        <button
          type="button"
          className="fs-line"
          aria-expanded="false"
          onClick={() => save({ ...prefs, collapsed: false })}
        >
          <span className="strong">Primeros pasos</span>
          <span className="muted small">{progress}</span>
          {list.next && (
            <span className="small fs-next-inline">
              Sigue: {list.next.title}
            </span>
          )}
        </button>
      </section>
    );

  return (
    <section className="fs" aria-labelledby="fs-title">
      <header className="fs-hdr">
        <div>
          <h2 id="fs-title">Primeros pasos</h2>
          <p className="muted small">
            {progress} listos
            <span className="sr-only"> de los pasos obligatorios</span>
          </p>
        </div>
        <div className="fs-tools">
          <button
            type="button"
            className="btn ghost small"
            aria-expanded="true"
            onClick={() => save({ ...prefs, collapsed: true })}
          >
            Plegar
          </button>
          <button
            type="button"
            className="btn ghost small"
            onClick={() => save({ ...prefs, dismissed: true })}
          >
            Cerrar
          </button>
        </div>
      </header>
      <div
        className="fs-meter"
        role="progressbar"
        aria-label="Avance de los primeros pasos"
        aria-valuemin={0}
        aria-valuemax={list.total}
        aria-valuenow={list.done}
      >
        <span
          className="fs-meter-fill"
          style={{ width: `${(list.done / list.total) * 100}%` }}
        />
      </div>
      <ol className="fs-steps">
        {list.steps.map((s) => {
          const isNext = list.next?.id === s.id;
          return (
            <li
              key={s.id}
              className={`fs-step ${s.state}${isNext ? " next" : ""}`}
              aria-current={isNext ? "step" : undefined}
            >
              <StepMark state={s.state} />
              <div className="fs-body">
                <p className="fs-title">
                  {s.title}
                  {s.optional && <span className="muted"> · opcional</span>}
                  <span className="sr-only"> · {STATE_LABEL[s.state]}</span>
                </p>
                {s.detail && <p className="muted small">{s.detail}</p>}
                {isNext &&
                  ("href" in s.action ? (
                    <Link
                      className="btn primary small fs-cta"
                      to={s.action.href}
                    >
                      {s.actionLabel}
                    </Link>
                  ) : (
                    <button
                      type="button"
                      className="btn primary small fs-cta"
                      onClick={() =>
                        "draft" in s.action && onDraft(s.action.draft)
                      }
                    >
                      {s.actionLabel}
                    </button>
                  ))}
              </div>
              {isNext && <AgentAvatar agent={s.agent} size={30} />}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
