import { useCallback } from "react";
import { NavLink, Outlet } from "react-router";
import { unwrap } from "../api/client";
import { useMe } from "../auth/AuthProvider";
import { useEvents, useLive } from "../events/EventsProvider";
import { useApi, useRuntime } from "./context";
import { useResource } from "./useResource";

const NAV = [
  { to: "/", label: "Hoy", end: true },
  { to: "/planes", label: "Planes" },
  { to: "/chat", label: "Chat" },
  { to: "/cobros", label: "Cobros" },
  { to: "/pagos", label: "Pagos" },
  { to: "/pacientes", label: "Pacientes" },
  { to: "/ajustes", label: "Ajustes" },
];

const LIVE_LABEL = {
  connecting: "Conectando",
  open: "En vivo",
  retrying: "Reconectando",
  stopped: "Sin conexión",
} as const;

export function Layout() {
  const me = useMe();
  const api = useApi();
  const { mock } = useRuntime();
  const { status } = useEvents();
  const pending = useResource(
    (signal) =>
      unwrap(
        api.GET("/plans", {
          params: { query: { status: "pending", limit: 20 } },
          signal,
        }),
      ),
    [api],
  );
  useLive(
    ["plan.created", "plan.updated", "local.plans"],
    useCallback(() => pending.reload(), [pending.reload]),
  );
  const pendingCount = pending.data?.items.length ?? 0;

  return (
    <div className="app">
      <a className="skip" href="#contenido">
        Saltar al contenido
      </a>
      <aside className="side">
        <div className="side-top">
          <span className="brand">En Corto</span>
          <span className={`live ${status}`} title="Eventos en vivo">
            <span className="dot" aria-hidden="true" />
            {LIVE_LABEL[status]}
          </span>
        </div>
        <p className="clinic">{me.profile?.clinic ?? "En Corto"}</p>
        <nav aria-label="Secciones">
          <ul>
            {NAV.map((item) => (
              <li key={item.to}>
                <NavLink to={item.to} end={item.end}>
                  {item.label}
                  {item.to === "/planes" && pendingCount > 0 && (
                    <span className="count">
                      <span aria-hidden="true">{pendingCount}</span>
                      <span className="sr-only">
                        {pendingCount} por aprobar
                      </span>
                    </span>
                  )}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        {mock && <p className="mock-tag">Simulador: datos de demo</p>}
      </aside>
      <main className="main" id="contenido" tabIndex={-1}>
        <Outlet />
      </main>
    </div>
  );
}
