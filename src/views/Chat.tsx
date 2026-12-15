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
import type { ChatMessage } from "../api/types";
import { useApi } from "../app/context";
import { useResource } from "../app/useResource";
import { AgentTag } from "../components/AgentAvatar";
import { Empty, ErrorState, Loading, PageHeader } from "../components/ui";
import { useLive } from "../events/EventsProvider";
import { agentForChatMessage } from "../lib/agents";
import { formatDateTime } from "../lib/format";
import { PlanCard } from "./Planes";

function newClientId(): string {
  return typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random()}`;
}

/** La propuesta de tu equipo, dentro de la conversación, con aprobar y rechazar. */
function InlinePlan({ planId }: { planId: string }) {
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
  if (plan.error && !plan.data)
    return (
      <Link className="bubble-link" to="/planes">
        Ver lo que propone tu equipo
      </Link>
    );
  if (!plan.data) return <p className="muted small">Cargando propuesta…</p>;
  return (
    <div className="bubble-plan">
      <PlanCard
        plan={plan.data}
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

export function Chat() {
  const api = useApi();
  // «Reagendar» deja el mensaje escrito en `?texto=`; se puede editar antes de mandar.
  const [params] = useSearchParams();
  const [text, setText] = useState(() => params.get("texto") ?? "");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [optimistic, setOptimistic] = useState<ChatMessage[]>([]);
  const endRef = useRef<HTMLDivElement>(null);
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

  // El historial llega del más reciente al más viejo; se pinta al revés.
  const server = history.data?.items ?? [];
  const known = new Set(server.map((m) => m.id));
  const messages = [...server]
    .reverse()
    .concat(optimistic.filter((m) => !known.has(m.id)));
  const waiting = messages.some(
    (m) => m.role === "operadora" && m.status === "queued",
  );

  // Al abrir, al mandar y al llegar una respuesta, la conversación baja al último mensaje.
  // biome-ignore lint/correctness/useExhaustiveDependencies: baja al llegar mensajes nuevos.
  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: "end" });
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

  return (
    <section className="chat">
      <PageHeader title="Chat" />
      <p className="muted lead">
        Habla con En Corto. Si propone hacer algo, te deja un plan para aprobar.
        Para cobrar, agendar o recordar también puedes usar «Nuevo».
      </p>
      <div
        className="chat-log"
        role="log"
        aria-live="polite"
        aria-label="Conversación con En Corto"
      >
        {history.loading ? (
          <Loading label="Cargando conversación" />
        ) : history.error && !history.data ? (
          <ErrorState error={history.error} onRetry={history.reload} />
        ) : messages.length === 0 ? (
          <Empty title="Aún no hay mensajes.">
            Escribe algo como «¿Cuánto llevo hoy?» o «Recuérdale a los que
            faltan».
          </Empty>
        ) : (
          messages.map((m) => (
            <div
              key={m.id}
              className={`bubble ${m.role === "operadora" ? "out" : "in"}`}
            >
              {(() => {
                const speaker = agentForChatMessage(m);
                return speaker ? (
                  <p className="bubble-from">
                    <AgentTag agent={speaker.id} />
                  </p>
                ) : null;
              })()}
              <p>{m.text}</p>
              <p className="meta">
                {formatDateTime(m.at)}
                {m.status === "queued" && " · enviado"}
                {m.status === "failed" && " · no se pudo procesar"}
              </p>
              {m.planId && <InlinePlan planId={m.planId} />}
            </div>
          ))
        )}
        {waiting && (
          <p className="muted small" role="status">
            En Corto está respondiendo…
          </p>
        )}
        <div ref={endRef} className="chat-end" />
      </div>
      <form className="composer" onSubmit={send}>
        <label className="sr-only" htmlFor="chat-text">
          Mensaje para En Corto
        </label>
        <textarea
          id="chat-text"
          rows={2}
          maxLength={2000}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKey}
          placeholder="Escribe a En Corto…"
        />
        <button
          className="btn primary"
          type="submit"
          disabled={sending || !text.trim()}
        >
          {sending ? "Enviando…" : "Enviar"}
        </button>
      </form>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
