// El equipo de En Corto, tal como lo presenta la landing. En el backend es un
// solo asistente con herramientas y pasos de plan distintos; aquí cada cosa se
// atribuye al rol que le toca según datos que la app ya tiene (tipo de paso,
// pago confirmado, chat). Nunca se inventa actividad: solo se firma lo que de
// verdad pasó. La app móvil usa exactamente esta tabla y estos nombres.
import type { Plan, PlanStep } from "../api/types";

export type AgentId =
  | "encorto"
  | "agenda"
  | "quien"
  | "memoria"
  | "banco"
  | "recordatorio";

/** Forma, paleta y cara del personaje en la landing (src/scripts/nube.js). */
export type AgentShape =
  | "nube"
  | "agenda"
  | "etiqueta"
  | "recibo"
  | "carpeta"
  | "campana";
export type AgentPalette =
  | "lima"
  | "nublado"
  | "sol"
  | "crema"
  | "gris"
  | "humo";
export type AgentFace =
  | "escucha"
  | "lee"
  | "propone"
  | "manda"
  | "desconfia"
  | "yacayo";

export interface Agent {
  id: AgentId;
  /** Nombre como se escribe en la landing y en la app móvil. */
  name: string;
  shape: AgentShape;
  palette: AgentPalette;
  face: AgentFace;
  /** Qué hace, en una línea. */
  does: string;
  /** Lo que nunca hace sin que ella apruebe (o, en El Banco, sin el banco). */
  never: string;
}

export const AGENTS: Record<AgentId, Agent> = {
  encorto: {
    id: "encorto",
    name: "En Corto",
    shape: "nube",
    palette: "lima",
    face: "escucha",
    does: "Habla contigo y te propone qué cobrar, a quién y cuánto. Manda los cobros CoDi que apruebes.",
    never: "Cobrar sin tu «sí». Primero te enseña a quién y cuánto.",
  },
  agenda: {
    id: "agenda",
    name: "La Agenda",
    shape: "agenda",
    palette: "crema",
    face: "lee",
    does: "Lee tus citas del día. Si lo apruebas, crea o mueve citas.",
    never: "Crear o mover una cita sin tu «sí».",
  },
  quien: {
    id: "quien",
    name: "Quién es quién",
    shape: "etiqueta",
    palette: "gris",
    face: "propone",
    does: "Busca de qué cliente hablas. Si tienes dos Luis, te pregunta cuál.",
    never: "Adivinar a quién cobrarle.",
  },
  memoria: {
    id: "memoria",
    name: "Memoria",
    shape: "carpeta",
    palette: "gris",
    face: "escucha",
    does: "Guarda lo que le pides recordar, como «el anticipo siempre es de $200».",
    never: "Guardar algo que tú no aprobaste.",
  },
  banco: {
    id: "banco",
    name: "El Banco",
    shape: "recibo",
    palette: "crema",
    face: "desconfia",
    does: "Confirma los pagos con el banco. No es inteligencia artificial: solo cuenta lo que el banco confirma.",
    never: "Dar por pagado un cobro por una captura o un «ya pagué».",
  },
  recordatorio: {
    id: "recordatorio",
    name: "El Recordatorio",
    shape: "campana",
    palette: "humo",
    face: "manda",
    does: "Le escribe solo a quien todavía no paga.",
    never: "Escribirle a quien no dio permiso ni a quien ya pagó.",
  },
};

export const AGENT_ORDER: AgentId[] = [
  "encorto",
  "agenda",
  "quien",
  "memoria",
  "banco",
  "recordatorio",
];

/** Quién propone cada tipo de paso. `message` no tiene rol propio en la landing: lo lleva En Corto. `attendance` es de La Agenda (igual que en la app móvil); `cancel` (cancelar un cobro) es de En Corto. */
export const AGENT_FOR_STEP: Record<PlanStep["kind"], AgentId> = {
  charge: "encorto",
  chargeNew: "encorto",
  move: "agenda",
  event: "agenda",
  remind: "recordatorio",
  remember: "memoria",
  patient: "quien",
  message: "encorto",
  attendance: "agenda",
  // Cancelar un cobro sin pagar (D24): lo propone En Corto, como el cobro.
  cancel: "encorto",
};

/** Las dudas de «Me falta para cobrar» (paciente ambiguo o sin permiso). */
export const AGENT_FOR_MISSING: AgentId = "quien";
/** «¡Ya cayó!» y todo lo que confirma un pago. */
export const AGENT_FOR_PAYMENT: AgentId = "banco";
/** Las respuestas del chat. */
export const AGENT_FOR_CHAT: AgentId = "encorto";

/**
 * Quién habla en un mensaje del chat. Si el servidor dice quién lo firma
 * (`agent`, D38: La Agenda, El Recordatorio…), ese; si no, las respuestas son
 * de En Corto y un «¡Ya cayó!» es la confirmación del banco. Un rol que este
 * cliente no conoce cae en la regla de siempre. Los mensajes de la operadora
 * no tienen rol.
 */
export function agentForChatMessage(message: {
  role: "operadora" | "asistente";
  text: string;
  agent?: string;
}): Agent | null {
  if (message.role !== "asistente") return null;
  if (message.agent && Object.hasOwn(AGENTS, message.agent))
    return AGENTS[message.agent as AgentId];
  return message.text.trimStart().startsWith("¡Ya cayó!")
    ? AGENTS[AGENT_FOR_PAYMENT]
    : AGENTS[AGENT_FOR_CHAT];
}

export function agentForStep(step: Pick<PlanStep, "kind">): Agent {
  return AGENTS[AGENT_FOR_STEP[step.kind] ?? "encorto"];
}

/** Los roles que intervienen en un plan, sin repetir y en orden de aparición. */
export function agentsForPlan(
  plan: Pick<Plan, "steps"> & { missing?: Plan["missing"] },
): Agent[] {
  const ids: AgentId[] = plan.steps.map(
    (s) => AGENT_FOR_STEP[s.kind] ?? "encorto",
  );
  if (plan.missing && plan.missing.length > 0) ids.push(AGENT_FOR_MISSING);
  return [...new Set(ids)].map((id) => AGENTS[id]);
}
