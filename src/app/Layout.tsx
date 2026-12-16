// El marco del dashboard: «un chat con mi equipo». Riel delgado a la izquierda
// (abajo en el teléfono), el equipo arriba al centro y la conversación en
// medio. Lo que antes era navegación principal (agenda, pacientes, cobros…)
// vive en «Más» y se puede pedir en el chat.

import { useCallback, useEffect } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { unwrap } from "../api/client";
import { useAuth } from "../auth/AuthProvider";
import { BrandMark, Icon } from "../components/Icon";
import { TeamBar } from "../components/TeamBar";
import { ChargeBlockedNotice } from "../components/ui";
import { useAlerts } from "../events/AlertsProvider";
import { useEvents, useLive } from "../events/EventsProvider";
import { RAIL, titleFor } from "../lib/navigation";
import { takeOnboarding, WELCOME_PATH } from "../lib/onboarding";
import { useVocab } from "./business";
import { CalendarProvider } from "./calendar";
import { useApi, useRuntime } from "./context";
import { TeamProvider, useTeam } from "./team";
import { ThemeProvider } from "./theme";
import { usePageTitle } from "./usePageTitle";

export { titleFor };

const LIVE_LABEL = {
  connecting: "Conectando",
  open: "En vivo",
  retrying: "Reconectando",
  stopped: "Sin conexión",
} as const;

function Rail() {
  const { unread } = useAlerts();
  const { pending } = useTeam();
  const { mock } = useRuntime();
  const pendingCount = pending.length;
  return (
    <nav className="rail" aria-label="Secciones">
      <Link to="/" className="rail-brand" aria-label="En Corto, ir al chat">
        <BrandMark size={36} />
      </Link>
      <ul>
        {RAIL.map((item) => {
          const badge =
            item.to === "/" ? pendingCount : item.to === "/feed" ? unread : 0;
          return (
            <li key={item.to} className={item.phone ? "on-phone" : "off-phone"}>
              <NavLink to={item.to} end={item.end}>
                <span className="rail-icon">
                  <Icon name={item.icon} size={22} />
                  {badge > 0 && (
                    <span className="count" aria-hidden="true">
                      {badge > 9 ? "9+" : badge}
                    </span>
                  )}
                </span>
                <span className="rail-label">{item.label}</span>
                {badge > 0 && (
                  <>
                    {" "}
                    <span className="sr-only">
                      {item.to === "/"
                        ? `${badge} por aprobar`
                        : `${badge} sin leer`}
                    </span>
                  </>
                )}
              </NavLink>
            </li>
          );
        })}
      </ul>
      {mock && (
        <p className="mock-tag" title="Simulador: datos de demo">
          Demo
        </p>
      )}
    </nav>
  );
}

export function Layout() {
  const { setMe, state } = useAuth();
  const navigate = useNavigate();
  const api = useApi();
  const { status } = useEvents();
  const path = useLocation().pathname;
  usePageTitle(titleFor(path, useVocab()));

  // El worker cambia el registro de la CLABE: se recarga /me para mostrarlo.
  useLive(
    ["bank.updated"],
    useCallback(() => {
      unwrap(api.GET("/me")).then(setMe, () => {});
    }, [api, setMe]),
  );

  // Recién dada de alta: la bienvenida, una sola vez por cuenta.
  const atHome = path === "/";
  const operatorId = state.status === "operator" ? state.me.operatorId : "";
  useEffect(() => {
    if (atHome && operatorId && takeOnboarding(operatorId))
      navigate(WELCOME_PATH, { replace: true });
  }, [atHome, operatorId, navigate]);

  const welcome = path === WELCOME_PATH || path.startsWith(`${WELCOME_PATH}/`);
  const isChat = path === "/" || path === "/chat";

  // El calendario envuelve las dos formas de la pantalla: la vuelta de Google
  // llega a «/» y salta a la bienvenida sin perder la conexión en curso.
  return (
    <ThemeProvider>
      <TeamProvider>
        <CalendarProvider>
          {welcome ? (
            // La bienvenida, limpia como el alta: solo la marca arriba.
            <div className="alta-screen">
              <a className="skip" href="#contenido">
                Saltar al contenido
              </a>
              <header className="alta-top">
                <span className="alta-brand" aria-hidden="true">
                  <BrandMark size={32} />
                </span>
              </header>
              <main className="alta" id="contenido" tabIndex={-1}>
                <Outlet />
              </main>
            </div>
          ) : (
            <div className="shell">
              <a className="skip" href="#contenido">
                Saltar al contenido
              </a>
              <Rail />
              <div className="stage">
                <header className="topbar">
                  <Link
                    to="/"
                    className="topbar-brand"
                    aria-label="En Corto, ir al chat"
                  >
                    <BrandMark size={30} />
                  </Link>
                  <TeamBar />
                  <span className={`live ${status}`} title="Eventos en vivo">
                    <span className="dot" aria-hidden="true" />
                    <span className="live-label">{LIVE_LABEL[status]}</span>
                  </span>
                </header>
                <main
                  className={isChat ? "main main-chat" : "main"}
                  id="contenido"
                  tabIndex={-1}
                >
                  {state.status === "operator" &&
                    state.me.canCharge === false && <ChargeBlockedNotice />}
                  <Outlet />
                </main>
              </div>
            </div>
          )}
        </CalendarProvider>
      </TeamProvider>
    </ThemeProvider>
  );
}
