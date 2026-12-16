// Cómo se pinta cada mensaje del chat. La conversación es la misma y en el
// mismo orden; solo cambia la forma: lo que el equipo platica va en burbuja y
// lo que es un hecho (cayó un pago, la cita quedó agendada, sigue sin
// confirmar) va como bloque firmado por quien lo hizo. El texto guardado no
// cambia: aquí solo se decide qué parte se enseña.
import { type AgentId, agentForChatMessage } from "./agents";

export interface ChatLike {
  role: "operadora" | "asistente";
  text: string;
  agent?: string;
  planId?: string;
}

export type ChatBlock =
  | { kind: "bubble"; text: string }
  | {
      kind: "event";
      agent: AgentId;
      /** El hecho, en una línea. */
      title: string;
      /** Lo demás del mensaje (la pregunta, el detalle), si hay. */
      detail: string[];
    };

/** Roles cuyos mensajes son avisos de algo que ya pasó, no plática. */
const EVENT_AGENTS: readonly AgentId[] = ["agenda", "recordatorio", "banco"];
/** Mensajes de antes de `agent` (D38): se reconocen por su emoji inicial. */
const LEGACY: readonly [RegExp, AgentId][] = [
  [/^📅/u, "agenda"],
  [/^⏰/u, "recordatorio"],
];
/** «📅 La Agenda: el pago…» → «El pago…» (el nombre ya va en la firma). */
const LEAD = /^(?:📅|⏰)\s*/u;
const SIGNED = /^(?:La Agenda|El Recordatorio|El Banco|En Corto):\s*/u;
/** «1️⃣», «🔟» o «11.» al inicio de un renglón: un paso de la propuesta. */
const STEP_LINE = /^\s*(?:[0-9]️?⃣|🔟|\d{1,2}\.\s)/u;
const ASK_LINE = /^\s*👉/u;
const stars = (text: string) => text.replace(/\*([^*\n]+)\*/g, "$1");
const upper = (text: string) =>
  text.charAt(0).toLocaleUpperCase("es-MX") + text.slice(1);

/** Quién firma el aviso, o null si el mensaje es plática. */
function eventAgent(message: ChatLike): AgentId | null {
  if (message.role !== "asistente" || message.planId) return null;
  const signer = agentForChatMessage(message)?.id;
  if (signer && signer !== "encorto")
    return EVENT_AGENTS.includes(signer) ? signer : null;
  if (message.agent) return null;
  const text = message.text.trimStart();
  return LEGACY.find(([mark]) => mark.test(text))?.[1] ?? null;
}

/**
 * El texto de una propuesta sin la lista de pasos: la tarjeta del plan que va
 * debajo ya los enseña uno por uno. Si al quitarlos no queda nada, se deja el
 * mensaje completo.
 */
export function proposalText(text: string): string {
  const lines = text.split("\n");
  const kept = lines.filter((l) => !STEP_LINE.test(l) && !ASK_LINE.test(l));
  // La lista también puede venir pegada al final de la última frase.
  const inline = kept
    .join("\n")
    .replace(/\s+(?:1️?⃣)\s[\s\S]*$/u, "")
    .trim();
  return inline || text.trim();
}

/** Burbuja o bloque, con el texto que se enseña. */
export function chatBlock(message: ChatLike): ChatBlock {
  const agent = eventAgent(message);
  if (!agent) {
    const text = stars(message.text);
    return {
      kind: "bubble",
      text:
        message.role === "asistente" && message.planId
          ? proposalText(text)
          : text,
    };
  }
  const [first = "", ...rest] = stars(message.text)
    .trim()
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  return {
    kind: "event",
    agent,
    title: upper(first.replace(LEAD, "").replace(SIGNED, "")),
    detail: rest,
  };
}

/** A dónde lleva el bloque: la agenda, o lo que ha caído. */
export const EVENT_LINK: Record<
  "agenda" | "recordatorio" | "banco",
  { to: string; label: string }
> = {
  agenda: { to: "/agenda", label: "Ver agenda" },
  recordatorio: { to: "/agenda", label: "Ver agenda" },
  banco: { to: "/feed", label: "Ver lo que ha caído" },
};
