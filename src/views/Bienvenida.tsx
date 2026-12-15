// La bienvenida, una sola vez después del alta: cómo va la CLABE en una línea,
// cobrar la primera consulta, conectar Google Calendar (opcional) o ir al chat.
import { useEffect } from "react";
import { Link } from "react-router";
import { unwrap } from "../api/client";
import { useCalendar } from "../app/calendar";
import { useApi } from "../app/context";
import { useResource } from "../app/useResource";
import { useMe } from "../auth/AuthProvider";
import { BankLine, PHASE_TEXT, useBankRetry } from "../components/SetupCards";
import { markWelcomed } from "../lib/onboarding";
import { firstName } from "../lib/signup";

/** Agregar paciente y, al guardar, el chat con el cobro escrito. */
export const FIRST_CHARGE_PATH = "/pacientes?nuevo=1&luego=cobrar";

const CALENDAR = "google-calendar";

function CalendarStep() {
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

  if (!list.data?.available) return null;
  const google = list.data.items.find((c) => c.provider === CALENDAR);
  if (!google) return null;
  const working = flow.phase !== "idle";
  return (
    <div className="welcome-calendar">
      {google.state === "active" ? (
        <p className="welcome-done" role="status">
          Google Calendar · Conectado
        </p>
      ) : (
        <>
          <button
            className="btn big"
            type="button"
            disabled={working || google.state === "closing"}
            onClick={() => void flow.start(CALENDAR, "/bienvenida")}
          >
            Conectar Google Calendar
          </button>
          <p className="welcome-sub">
            Para ver tus citas aquí. Solo cambia algo si tú apruebas.
          </p>
        </>
      )}
      {working && (
        <p className="welcome-sub" role="status">
          {PHASE_TEXT[flow.phase as keyof typeof PHASE_TEXT]}
        </p>
      )}
      {flow.message && (
        <p
          className={flow.message.tone === "error" ? "error" : "welcome-sub"}
          role={flow.message.tone === "error" ? "alert" : "status"}
        >
          {flow.message.text}{" "}
          <button
            className="btn ghost small"
            type="button"
            onClick={flow.dismiss}
          >
            Entendido
          </button>
        </p>
      )}
    </div>
  );
}

export function Bienvenida() {
  const me = useMe();
  const name = firstName(me.profile?.name ?? "");
  const { retry, retrying, error } = useBankRetry();
  const operatorId = me.operatorId;
  useEffect(() => {
    markWelcomed(operatorId);
  }, [operatorId]);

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
          Cobra tu primera consulta
        </Link>
        <CalendarStep />
        <Link className="welcome-link" to="/">
          Ir al chat
        </Link>
      </div>
    </section>
  );
}
