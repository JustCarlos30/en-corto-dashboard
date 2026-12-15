// El trabajo del equipo como proceso: un renglón por paso, con quién lo hace a
// la izquierda (unidos por un riel) y en qué va a la derecha. La marca dice el
// estado; las palabras solo aparecen cuando hay algo que saber («Mandado,
// esperando al banco», «No se hizo»).
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { AGENTS, type AgentId } from "../lib/agents";
import type { StepTone } from "../lib/process";
import { AgentAvatar } from "./AgentAvatar";

const TONE_WORD: Record<StepTone, string> = {
  wait: "Por aprobar",
  live: "En curso",
  ok: "Hecho",
  bad: "No se hizo",
  off: "Sin hacer",
};

const TONE_GLYPH: Partial<Record<StepTone, string>> = { ok: "✓", bad: "!" };

/** La marca de estado de un paso. */
export function StateMark({ tone }: { tone: StepTone }) {
  return (
    <span className={`proc-mark ${tone}`}>
      <span aria-hidden="true">{TONE_GLYPH[tone]}</span>
      <span className="sr-only">{TONE_WORD[tone]}</span>
    </span>
  );
}

/** Casilla para elegir un paso (o todos los de un grupo). */
export function PickBox({
  checked,
  partial = false,
  onToggle,
  label,
}: {
  checked: boolean;
  /** Algunos sí y otros no. */
  partial?: boolean;
  onToggle: () => void;
  label: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = partial;
  }, [partial]);
  return (
    <input
      ref={ref}
      className="proc-pick"
      type="checkbox"
      checked={checked}
      onChange={onToggle}
      aria-label={label}
    />
  );
}

/**
 * Un paso del proceso. `agent` pone la cara y el nombre de quien lo hace; sin
 * él es un renglón hijo (dentro de un grupo abierto). `right` es la casilla
 * para elegirlo; sin ella va la marca de estado.
 */
export function ProcessRow({
  agent,
  text,
  note,
  tone,
  right,
  children,
}: {
  agent?: AgentId;
  text: ReactNode;
  note?: string | null;
  tone?: StepTone;
  right?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <li className={agent ? "proc-row" : "proc-row child"}>
      <span className="proc-rail" aria-hidden="true">
        {agent ? (
          <AgentAvatar agent={agent} size={22} />
        ) : (
          <span className="proc-node" />
        )}
      </span>
      <div className="proc-body">
        {agent && <span className="proc-who">{AGENTS[agent].name}</span>}
        <span className="proc-text">{text}</span>
        {note && <span className={`proc-note ${tone ?? ""}`}>{note}</span>}
        {children}
      </div>
      {right ?? (tone ? <StateMark tone={tone} /> : null)}
    </li>
  );
}

/**
 * Varios pasos iguales en un solo renglón («12 cobros CoDi»). El botón los
 * despliega uno por uno.
 */
export function ProcessFold({
  agent,
  title,
  note,
  tone,
  right,
  children,
}: {
  agent: AgentId;
  title: string;
  note?: string | null;
  tone?: StepTone;
  right?: ReactNode;
  /** Los pasos del grupo, como `ProcessRow` sin `agent`. */
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <ProcessRow
      agent={agent}
      tone={tone}
      right={right}
      note={note}
      text={
        <button
          type="button"
          className="proc-fold"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((v) => !v)}
        >
          {title}
          <span className="proc-caret" aria-hidden="true" />
          <span className="sr-only">
            {open ? "Ocultar cada uno" : "Ver cada uno"}
          </span>
        </button>
      }
    >
      <ul className="proc proc-children" id={id} hidden={!open}>
        {children}
      </ul>
    </ProcessRow>
  );
}

/** La lista de pasos. */
export function Process({
  children,
  label,
}: {
  children: ReactNode;
  label?: string;
}) {
  return (
    <ul className="proc" aria-label={label}>
      {children}
    </ul>
  );
}

/** El equipo está trabajando en algo (por ejemplo, armando la respuesta). */
export function Working({ agent, text }: { agent: AgentId; text: string }) {
  return (
    <p className="proc-working" role="status">
      <AgentAvatar agent={agent} size={22} />
      <span>{text}</span>
      <span className="proc-mark live" aria-hidden="true" />
    </p>
  );
}
