// La casa del dashboard: la plática con tu equipo. Las propuestas llegan dentro
// de la conversación y se aprueban ahí; lo que tu equipo dejó por aprobar sin
// mensaje (lo que armaste en «Nuevo» o lo que pidió un paciente) aparece al
// final, firmado por quien lo propone. A la derecha, en pantallas anchas, el
// día en corto.

import {
  type FormEvent,
  type KeyboardEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { Link, useSearchParams } from "react-router";
import { errorMessage, unwrap } from "../api/client";
import type { Charge, ChatMessage, Plan } from "../api/types";
import { useVocab } from "../app/business";
import { useApi } from "../app/context";
import { useTeam } from "../app/team";
import { useResource } from "../app/useResource";
import { useMe } from "../auth/AuthProvider";
import { AgentAvatar, AgentTag } from "../components/AgentAvatar";
import { FirstStepsCard } from "../components/FirstSteps";
import { Icon } from "../components/Icon";
import { Working } from "../components/Process";
import {
  CardsSkeleton,
  ChatSkeleton,
  Skeleton,
  SkeletonRegion,
} from "../components/Skeleton";
import { ErrorState, StatusBadge, TestModeNotice } from "../components/ui";
import { useWeek, WeekStrip } from "../components/WeekStrip";
import { useLive } from "../events/EventsProvider";
import { AGENTS, agentForChatMessage, agentsForPlan } from "../lib/agents";
import { chargeMode } from "../lib/bank";
import { type ChatBlock, chatBlock, EVENT_LINK } from "../lib/chatBlocks";
import { daySummary } from "../lib/day";
import {
  type AccountSignals,
  bankSignal,
  calendarConnected,
  cardMode,
  chargesInfo,
  chatShortcuts,
  clientsInfo,
  firstSteps,
} from "../lib/firstSteps";
import {
  formatDate,
  formatDateTime,
  formatMoney,
  formatTime,
  todayMx,
} from "../lib/format";
import { firstName } from "../lib/signup";
import { plainText } from "../lib/team";
import { dayCount } from "../lib/week";
import { FIRST_CHARGE_PATH } from "./Bienvenida";
import { PlanCard } from "./Planes";

function newClientId(): string {
  return typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random()}`;
}

/** Ideas para empezar: llenan el mensaje, no lo mandan. */
export const SUGGESTIONS = [
  "¿Cuánto llevo hoy?",
  "Recuérdale a los que faltan",
  "Agenda a Ana mañana a las 10",
  "Guarda que el anticipo es de $200",
];

/** La propuesta de tu equipo, dentro de la conversación, con aprobar y rechazar. */
function InlinePlan({ planId, initial }: { planId: string; initial?: Plan }) {
  const api = useApi();
  const [running, setRunning] = useState(false);
  const plan = useResource(
    (signal) =>
      unwrap(
        api.GET("/plans/{id}", { params: { path: { id: planId } }, signal }),
      ),
    [api, planId],
  );
  useLive(
    ["plan.updated"],
    useCallback(() => {
      setRunning(false);
      plan.reload();
    }, [plan.reload]),
  );
  // El estado de cada cobro (chargeState) se lee del cobro en cada respuesta.
  useLive(
    ["charge.updated", "payment.verified"],
    useCallback(() => plan.reload(), [plan.reload]),
  );
  const data = plan.data ?? initial;
  if (plan.error && !data)
    return (
      <Link className="bubble-link" to="/planes">
        Ver lo que propone tu equipo
      </Link>
    );
  if (!data)
    return (
      <div className="bubble-plan">
        <CardsSkeleton label="Cargando lo que propone" count={1} lines={2} />
      </div>
    );
  return (
    <div className="bubble-plan">
      <PlanCard
        plan={data}
        running={running}
        onStale={plan.reload}
        onDone={(done) => {
          setRunning(done?.status === "pending");
          plan.reload();
        }}
      />
    </div>
  );
}

/** Un aviso del equipo: quién lo firma, qué pasó y a dónde ir a verlo. */
function EventBlock({
  block,
  at,
}: {
  block: Extract<ChatBlock, { kind: "event" }>;
  at: string;
}) {
  const link = EVENT_LINK[block.agent as keyof typeof EVENT_LINK];
  return (
    <article className={`chat-event ${block.agent}`}>
      <AgentAvatar agent={block.agent} size={28} />
      <div className="chat-event-body">
        <p className="chat-event-head">
          <strong>{AGENTS[block.agent].name}</strong>
          <span className="meta">{formatDateTime(at)}</span>
        </p>
        <p className="chat-event-title">{block.title}</p>
        {block.detail.map((line) => (
          <p key={line} className="chat-event-detail">
            {line}
          </p>
        ))}
        {link && (
          <Link className="chat-event-link" to={link.to}>
            {link.label}
          </Link>
        )}
      </div>
    </article>
  );
}

/** Lo que espera tu sí y no vino de un mensaje: se abre aquí mismo. */
function Waiting({ plans }: { plans: Plan[] }) {
  const v = useVocab();
  const [open, setOpen] = useState<string | null>(null);
  if (plans.length === 0) return null;
  const lead = agentsForPlan(plans[0] as Plan)[0];
  return (
    <div className="bubble in">
      <p className="bubble-from">
        <AgentTag agent={lead?.id ?? "encorto"} />
      </p>
      <p>
        {plans.length === 1
          ? "Esto espera tu sí:"
          : `Hay ${plans.length} cosas que esperan tu sí:`}
      </p>
      <ul className="waiting">
        {plans.map((p) => (
          <li key={p.id}>
            <div className="waiting-row">
              <span>
                <strong>
                  {p.source === "patient"
                    ? `Un ${v.client} pide cambiar su cita`
                    : p.source === "app"
                      ? "Lo que pediste tú"
                      : "Tu equipo propone"}
                </strong>
                <span className="muted small">
                  {" "}
                  · {plainText(p.steps[0]?.summary ?? "")}
                  {p.steps.length > 1 && ` y ${p.steps.length - 1} más`}
                </span>
              </span>
              <button
                className="btn small"
                type="button"
                aria-expanded={open === p.id}
                onClick={() => setOpen(open === p.id ? null : p.id)}
              >
                {open === p.id ? "Ocultar" : "Revisar"}
              </button>
            </div>
            {open === p.id && <InlinePlan planId={p.id} initial={p} />}
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Tu día y tu semana (solo pantallas anchas): cómo va hoy, los 7 días que
 * vienen con sus citas y, del día elegido, cada cita con su estado.
 */
function TodayPanel() {
  const { pending } = useTeam();
  const today = todayMx();
  const week = useWeek(today);
  const [picked, setPicked] = useState<string | null>(null);
  const day = picked ?? today;
  const todayItems = week.data?.[0]?.items;
  const summary = todayItems ? daySummary(todayItems) : null;
  const items = week.data?.find((d) => d.day === day)?.items;
  return (
    <aside className="today" aria-labelledby="t-today">
      <h2 id="t-today">Hoy en corto</h2>
      {!summary && week.error ? (
        <p className="muted small">
          No pude leer tu día.{" "}
          <button
            className="btn ghost small"
            type="button"
            onClick={week.reload}
          >
            Reintentar
          </button>
        </p>
      ) : !summary ? (
        <SkeletonRegion label="Cargando tu día">
          <Skeleton w="70%" h="1.9rem" />
          <Skeleton w="85%" h="0.85rem" className="sk-gap" />
        </SkeletonRegion>
      ) : summary.total === 0 ? (
        <p className="today-big">Sin cobros hoy</p>
      ) : (
        <>
          <p className="today-big">
            Van {summary.paid} de {summary.total}
          </p>
          <p className="muted small">
            <strong className="accent-text">
              {formatMoney(summary.confirmedMinor)}
            </strong>{" "}
            confirmado por el banco
          </p>
          <div
            className="meter"
            role="img"
            aria-label={`${summary.paid} de ${summary.total} pagadas`}
          >
            <span
              style={{ width: `${(summary.paid / summary.total) * 100}%` }}
            />
          </div>
        </>
      )}
      <section className="today-week" aria-labelledby="t-week">
        <h3 id="t-week">Tu semana</h3>
        <WeekStrip
          start={today}
          days={week.data?.map((d) => dayCount(d.day, d.items))}
          selected={day}
          onPick={(next) => setPicked(next === today ? null : next)}
        />
        {items && (
          <DayList
            items={items}
            empty={
              day === today ? "Hoy no hay citas." : "Ese día no hay citas."
            }
            label={`Citas del ${formatDate(day)}`}
          />
        )}
      </section>
      <ul className="today-links">
        <li>
          <Link to="/planes">
            <Icon name="aprobar" size={18} />
            Por aprobar
            <span className="muted">{pending.length}</span>
          </Link>
        </li>
        <li>
          <Link to="/agenda">
            <Icon name="agenda" size={18} />
            Agenda completa
          </Link>
        </li>
        <li>
          <Link to="/feed">
            <Icon name="feed" size={18} />
            Lo que ha caído
          </Link>
        </li>
        <li>
          <Link to="/nuevo">
            <Icon name="nuevo" size={18} />
            Nuevo cobro, cita o recordatorio
          </Link>
        </li>
      </ul>
    </aside>
  );
}

const DAY_LIST_MAX = 5;

/** Las citas de un día, en corto: hora, quién y en qué va su cobro. */
function DayList({
  items,
  empty,
  label,
}: {
  items: readonly Charge[];
  empty: string;
  label: string;
}) {
  const all = items.filter((c) => c.status !== "cancelled");
  if (all.length === 0) return <p className="muted small">{empty}</p>;
  // El panel es un vistazo: las primeras, y el resto en la agenda.
  const shown = all.slice(0, DAY_LIST_MAX);
  return (
    <>
      <ul className="today-day" aria-label={label}>
        {shown.map((c) => (
          <li key={c.id}>
            <Link to={`/cobros/${c.id}`}>
              <span className="time">{formatTime(c.appointmentAt)}</span>
              <span className="who">{c.patient.alias}</span>
              <StatusBadge
                status={c.status}
                attendanceOnly={c.attendanceOnly}
              />
            </Link>
          </li>
        ))}
      </ul>
      {all.length > shown.length && (
        <Link className="today-more" to="/agenda">
          Ver las {all.length} en la agenda
        </Link>
      )}
    </>
  );
}

export function Chat() {
  const v = useVocab();
  const api = useApi();
  const me = useMe();
  const { pending, setWaiting, loaded: teamLoaded } = useTeam();
  // «Reagendar» deja el mensaje escrito en `?texto=`; se puede editar antes de mandar.
  const [params] = useSearchParams();
  const [text, setText] = useState(() => params.get("texto") ?? "");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [optimistic, setOptimistic] = useState<ChatMessage[]>([]);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const history = useResource(
    (signal) =>
      unwrap(
        api.GET("/chat/messages", {
          params: { query: { limit: 100 } },
          signal,
        }),
      ),
    [api],
  );
  useLive(
    ["chat.message", "plan.created", "plan.updated"],
    useCallback(() => history.reload(), [history.reload]),
  );
  const patients = useResource(
    (signal) =>
      unwrap(api.GET("/patients", { params: { query: { limit: 1 } }, signal })),
    [api],
  );
  // Para «Primeros pasos» y las ideas del chat: dónde va la cuenta, leído del servidor.
  const charges = useResource(
    (signal) =>
      unwrap(api.GET("/charges", { params: { query: { limit: 50 } }, signal })),
    [api],
  );
  const connections = useResource(
    (signal) => unwrap(api.GET("/connections", { signal })),
    [api],
  );
  useLive(
    ["charge.updated", "payment.verified"],
    useCallback(() => charges.reload(), [charges.reload]),
  );
  // Cargando o con error, una señal no se sabe (null): nada se afirma sin saberlo.
  const ok = <T,>(r: { data: T | undefined; error: unknown }) =>
    r.error ? undefined : r.data;
  const patientsPage = ok(patients);
  const chargesPage = ok(charges);
  const connectionsList = ok(connections);
  const signals: AccountSignals = {
    pending: teamLoaded ? pending.length : null,
    clients: patientsPage ? clientsInfo(patientsPage) : null,
    charges: chargesPage ? chargesInfo(chargesPage.items) : null,
    calendar: connectionsList ? calendarConnected(connectionsList.items) : null,
    bank: bankSignal(me),
    clientChannel: me.clientChannel ?? null,
  };
  const checklist = firstSteps(signals, v);

  // El historial llega del más reciente al más viejo; se pinta al revés.
  const server = history.data?.items ?? [];
  const seenIds = new Set(server.map((m) => m.id));
  const messages = [...server]
    .reverse()
    .concat(optimistic.filter((m) => !seenIds.has(m.id)));
  const waiting = messages.some(
    (m) => m.role === "operadora" && m.status === "queued",
  );
  useEffect(() => {
    setWaiting(waiting);
    return () => setWaiting(false);
  }, [waiting, setWaiting]);

  const linked = new Set(messages.map((m) => m.planId).filter(Boolean));
  const loose = pending.filter((p) => !linked.has(p.id));

  // Al abrir, al mandar y al llegar una respuesta, la conversación baja al último mensaje.
  // biome-ignore lint/correctness/useExhaustiveDependencies: baja al llegar mensajes nuevos.
  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: "end" });
    // Las propuestas se cargan después y crecen la conversación: otra vez al final.
    const later = setTimeout(
      () => endRef.current?.scrollIntoView?.({ block: "end" }),
      700,
    );
    return () => clearTimeout(later);
  }, [messages.length, history.loading, waiting]);

  async function send(event?: FormEvent) {
    event?.preventDefault();
    const value = text.trim();
    if (!value || sending) return;
    setSending(true);
    setError(null);
    try {
      const message = await unwrap(
        api.POST("/chat/messages", {
          body: { text: value, clientId: newClientId() },
        }),
      );
      setOptimistic((list) => [...list, message]);
      setText("");
      history.reload();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setSending(false);
    }
  }

  function onKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void send();
    }
  }

  function suggest(value: string) {
    setText(value);
    inputRef.current?.focus();
  }

  const name = firstName(me.profile?.name ?? "");
  const shortcuts = chatShortcuts(signals);
  // Cuenta sin pacientes: lo primero es agregar uno (no sugerir cobros).
  const hasPatients = (patients.data?.items.length ?? 1) > 0;
  const firstRun =
    !history.loading && messages.length === 0 && patients.data && !hasPatients;

  return (
    <div className="chat-home">
      <section className="chat" aria-labelledby="t-chat">
        <h1 id="t-chat" className="sr-only">
          Chat con tu equipo
        </h1>
        {/* Con `canCharge: false` el aviso de «solo asistencia» ya va arriba. */}
        {chargeMode(me) === "test" && <TestModeNotice />}
        <div
          className="chat-log"
          role="log"
          aria-live="polite"
          aria-label="Conversación con En Corto"
        >
          <div className="bubble in hello">
            <p className="bubble-from">
              <AgentTag agent="encorto" />
            </p>
            <p>
              {name ? `Hola, ${name}. ` : "Hola. "}
              Pídeme lo que necesites: cobrar, agendar, recordar o guardar algo.
              Te dejo cada propuesta aquí y no se hace nada sin tu sí.
            </p>
          </div>
          {messages.length === 0 && !history.loading && (
            <FirstStepsCard
              list={checklist}
              operatorId={me.operatorId}
              onDraft={suggest}
            />
          )}
          {firstRun &&
            cardMode(checklist, { dismissed: false, collapsed: false }) ===
              "hidden" && (
              <div className="first-run">
                <Link className="btn primary big" to={FIRST_CHARGE_PATH}>
                  Agrega a tu primer {v.client}
                </Link>
              </div>
            )}
          {history.loading ? (
            <ChatSkeleton label="Cargando conversación" />
          ) : history.error && !history.data ? (
            <ErrorState error={history.error} onRetry={history.reload} />
          ) : (
            messages.map((m) => {
              const block = chatBlock(m);
              // Un hecho (cayó un pago, quedó agendada, sigue sin confirmar):
              // bloque firmado por quien lo hizo, no una burbuja más.
              if (block.kind === "event")
                return <EventBlock key={m.id} block={block} at={m.at} />;
              const speaker = agentForChatMessage(m);
              return (
                <div
                  key={m.id}
                  className={`bubble ${m.role === "operadora" ? "out" : "in"}`}
                >
                  {speaker && (
                    <p className="bubble-from">
                      <AgentTag agent={speaker.id} />
                    </p>
                  )}
                  <p className="bubble-text">{block.text}</p>
                  <p className="meta">
                    {formatDateTime(m.at)}
                    {m.status === "queued" && " · enviado"}
                    {m.status === "failed" && " · no se pudo procesar"}
                  </p>
                  {m.planId && <InlinePlan planId={m.planId} />}
                </div>
              );
            })
          )}
          {!history.loading && <Waiting plans={loose} />}
          {waiting && (
            <Working
              agent="encorto"
              text="Leyendo tu mensaje y armando la propuesta…"
            />
          )}
          <div ref={endRef} className="chat-end" />
        </div>
        <div className="composer-wrap">
          {!history.loading && messages.length === 0 && hasPatients && (
            <ul className="chips" aria-label="Ideas para empezar">
              {(shortcuts.length > 0
                ? shortcuts
                : SUGGESTIONS.map((label) => ({
                    id: label,
                    label,
                    draft: label,
                  }))
              ).map((s) => (
                <li key={s.id}>
                  {"href" in s && s.href ? (
                    <Link className="chip" to={s.href}>
                      {s.label}
                    </Link>
                  ) : (
                    <button
                      type="button"
                      className="chip"
                      onClick={() => suggest(s.draft ?? s.label)}
                    >
                      {s.label}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          <form className="composer" onSubmit={send}>
            <label className="sr-only" htmlFor="chat-text">
              Mensaje para En Corto
            </label>
            <textarea
              ref={inputRef}
              id="chat-text"
              rows={1}
              maxLength={2000}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={onKey}
              placeholder="Escribe a tu equipo…"
            />
            <button
              className="btn primary send"
              type="submit"
              aria-label="Enviar"
              disabled={sending || !text.trim()}
            >
              <Icon name="enviar" size={20} />
            </button>
          </form>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <p className="composer-hint">
            Enter manda · Shift + Enter, otra línea ·{" "}
            <Link to="/nuevo">o usa un formulario</Link>
          </p>
        </div>
      </section>
      <TodayPanel />
    </div>
  );
}
