// Tu equipo, arriba al centro: los seis personajes. El que está trabajando
// (escribiendo o con algo por aprobar) sube, lleva aro lima y su cuenta. Todo
// el bloque es un enlace a «Lo que ha hecho tu equipo».
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { useTeam } from "../app/team";
import { AGENTS } from "../lib/agents";
import { teamActivity, teamStatusLine } from "../lib/team";
import { AgentAvatar } from "./AgentAvatar";

function useNow(intervalMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}

export function TeamBar() {
  const { pending, waiting, hasHistory } = useTeam();
  const now = useNow();
  const team = teamActivity(pending, waiting, now);
  const line = teamStatusLine(team);
  // Cuenta nueva sin nada hecho: no se presume un equipo ni un historial.
  if (!hasHistory && pending.length === 0 && !waiting) return null;
  return (
    <Link
      to="/historial"
      className="teambar"
      aria-label={`Tu equipo. ${line}. Abre lo que ha hecho tu equipo.`}
    >
      <span className="teambar-faces" aria-hidden="true">
        {team.map((a) => (
          <span
            key={a.id}
            className={`teambar-face ${a.activity}`}
            title={`${AGENTS[a.id].name}${a.activity === "propone" ? ` · ${a.pending} por aprobar` : a.activity === "escribiendo" ? " · escribiendo" : ""}`}
          >
            <AgentAvatar
              agent={a.id}
              size={a.id === "encorto" ? 30 : 24}
              face={a.activity === "en-espera" ? undefined : "propone"}
            />
            {a.pending > 0 && (
              <span className="teambar-count">{a.pending}</span>
            )}
          </span>
        ))}
      </span>
      <span className="teambar-line" aria-hidden="true">
        {line}
      </span>
    </Link>
  );
}
