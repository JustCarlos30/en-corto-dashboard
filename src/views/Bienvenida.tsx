// Después del alta, una sola vez por cuenta y en dos pasos de la misma ruta:
// «Conecta tus herramientas» (/bienvenida, opcional) y «Listo» (/bienvenida/listo):
// cómo va la CLABE en una línea, cobrar la primera consulta o ir al chat.
// La vuelta de Google (ventana o redirección) regresa a /bienvenida.

import { useEffect, useRef } from "react";
import { Link, useNavigate } from "react-router";
import { unwrap } from "../api/client";
import { useVocab } from "../app/business";
import { useCalendar } from "../app/calendar";
import { useApi } from "../app/context";
import { useResource } from "../app/useResource";
import { useMe } from "../auth/AuthProvider";
import { Icon } from "../components/Icon";
import { BankLine, PHASE_TEXT, useBankRetry } from "../components/SetupCards";
import { Skeleton, SkeletonRegion } from "../components/Skeleton";
import { ErrorState } from "../components/ui";
import { firstVisit } from "../lib/business";
import { LISTO_PATH, markWelcomed, WELCOME_PATH } from "../lib/onboarding";
import { firstName } from "../lib/signup";

/** Agregar paciente y, al guardar, el chat con el cobro escrito. */
export const FIRST_CHARGE_PATH = "/pacientes?nuevo=1&luego=cobrar";

const CALENDAR = "google-calendar";

/** Las conexiones, recargadas cuando el flujo de Google termina. */
function useGoogleCalendar() {
  const api = useApi();
  const flow = useCalendar();
  const list = useResource(
    (signal) => unwrap(api.GET("/connections", { signal })),
    [api],
  );
  const reload = list.reload;
  useEffect(() => {
    if (flow.version > 0) reload();
  }, [flow.version, reload]);
  const google = list.data?.available
    ? list.data.items.find((c) => c.provider === CALENDAR)
    : undefined;
  return { flow, list, google, connected: google?.state === "active" };
}

function useMarkWelcomed() {
  const operatorId = useMe().operatorId;
  useEffect(() => {
    markWelcomed(operatorId);
  }, [operatorId]);
}

/** «Conecta tus herramientas»: la agenda, opcional, justo después de activar. */
export function Herramientas() {
  useMarkWelcomed();
  const navigate = useNavigate();
  const { flow, list, google, connected } = useGoogleCalendar();
  const titleRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    titleRef.current?.focus();
  }, []);

  const working = flow.phase !== "idle";
  const loading = list.loading && !list.data;
  // «Listo: Google Calendar quedó conectado.» ya lo dice el chip «Conectado».
  const message = flow.message?.tone === "ok" ? null : flow.message;

  return (
    <div className="alta-step tools">
      <h1 ref={titleRef} tabIndex={-1}>
        Conecta tus herramientas
      </h1>
      <p className="alta-support">
        Opcional. Puedes hacerlo después en Conectores.
      </p>
      <section className="tools-group" aria-labelledby="t-agenda">
        <h2 id="t-agenda" className="tools-title">
          Agenda
        </h2>
        <ul className="tools-list">
          <li className="tool">
            <Icon name="calendario" size={24} className="tool-icon" />
            <div className="tool-text">
              <p className="tool-name" id="tool-google">
                Google Calendar
              </p>
              <p className="tool-help">
                Ve tus citas aquí. Solo cambia algo si tú apruebas.
              </p>
            </div>
            <div className="tool-action" aria-live="polite">
              {loading ? (
                <SkeletonRegion label="Revisando tu calendario">
                  <Skeleton shape="pill" w="6rem" h="2.75rem" />
                </SkeletonRegion>
              ) : connected ? (
                <span className="badge ok-soft tool-chip">Conectado</span>
              ) : google && google.state !== "closing" ? (
                <button
                  className="btn"
                  type="button"
                  aria-describedby="tool-google"
                  disabled={working}
                  onClick={() => void flow.start(CALENDAR, WELCOME_PATH)}
                >
                  Conectar
                </button>
              ) : null}
            </div>
          </li>
          <li className="tool is-soon">
            <span className="sr-only">Outlook Calendar, pronto</span>
            <Icon name="calendario" size={24} className="tool-icon" />
            <div className="tool-text" aria-hidden="true">
              <p className="tool-name">Outlook Calendar</p>
            </div>
            <div className="tool-action" aria-hidden="true">
              <span className="badge muted tool-chip">Pronto</span>
            </div>
          </li>
        </ul>
        {Boolean(list.error) && !list.data && (
          <ErrorState error={list.error} onRetry={list.reload} />
        )}
        {list.data && !google && (
          <p className="tool-note">
            Las conexiones todavía no están disponibles en tu cuenta.
          </p>
        )}
        {working && (
          <p className="tool-note" role="status">
            {PHASE_TEXT[flow.phase as keyof typeof PHASE_TEXT]}
          </p>
        )}
        {message && (
          <p
            className={message.tone === "error" ? "error" : "tool-note"}
            role={message.tone === "error" ? "alert" : "status"}
          >
            {message.text}{" "}
            <button
              className="btn ghost small"
              type="button"
              onClick={flow.dismiss}
            >
              Entendido
            </button>
          </p>
        )}
      </section>
      <button
        className={`btn big block tools-next ${connected ? "primary" : "ghost"}`}
        type="button"
        onClick={() => navigate(LISTO_PATH)}
      >
        {connected ? "Continuar" : "Lo hago después"}
      </button>
    </div>
  );
}

/** «Listo, Mariana.»: la CLABE, la primera consulta y el chat. */
export function Bienvenida() {
  const v = useVocab();
  useMarkWelcomed();
  const me = useMe();
  const name = firstName(me.profile?.name ?? "");
  const { retry, retrying, error } = useBankRetry();
  const { list, connected } = useGoogleCalendar();
  const remind = !list.loading && !connected;

  return (
    <section className="welcome" aria-labelledby="t-bienvenida">
      <h1 id="t-bienvenida">{name ? `Listo, ${name}.` : "Listo."}</h1>
      {me.profile && me.bank && (
        <div className="welcome-bank">
          <BankLine clabeMasked={me.profile.clabeMasked} bank={me.bank} />
          {me.bank.status === "rechazada" && (
            <div className="row wrap">
              {me.bank.canRetry && (
                <button
                  className="btn"
                  type="button"
                  disabled={retrying}
                  onClick={() => void retry()}
                >
                  {retrying ? "Reintentando…" : "Reintentar registro"}
                </button>
              )}
              <Link className="btn ghost" to="/ajustes">
                Corregir CLABE
              </Link>
            </div>
          )}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
        </div>
      )}
      <div className="welcome-actions">
        <Link className="btn primary big" to={FIRST_CHARGE_PATH}>
          Cobra {firstVisit(v)}
        </Link>
        <Link className="welcome-link" to="/">
          Ir al chat
        </Link>
        {remind && (
          <p className="welcome-later">
            Tu agenda la conectas cuando quieras en{" "}
            <span className="nowrap">
              <Link className="welcome-later-link" to="/conectores">
                Conectores
              </Link>
              .
            </span>
          </p>
        )}
      </div>
    </section>
  );
}
