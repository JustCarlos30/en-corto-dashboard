// «Tu equipo»: los roles del asistente, como los presenta la landing. Es un
// solo asistente con herramientas distintas; aquí se ve quién propone qué.

import { Link } from "react-router";
import { useVocab } from "../app/business";
import { AgentAvatar } from "../components/AgentAvatar";
import { PageHeader } from "../components/ui";
import { AGENT_ORDER, AGENTS } from "../lib/agents";

export function Equipo() {
  const v = useVocab();
  return (
    <section aria-labelledby="t-equipo">
      <PageHeader title="Tu equipo" />
      <h2 id="t-equipo" className="sr-only">
        Quién hace qué
      </h2>
      <p className="muted lead">
        Seis roles llevan tu agenda y tú apruebas. Son los roles de un mismo
        asistente: en cada paso de un plan verás cuál lo propone. El Banco no es
        inteligencia artificial: solo cuenta lo que el banco confirma.
      </p>
      <p className="lead">
        <Link to="/alma">El alma de tu equipo</Link>: define cómo trabaja y cómo
        le habla a tus {v.clients}.
      </p>
      <ul className="team">
        {AGENT_ORDER.map((id) => {
          const agent = AGENTS[id];
          return (
            <li key={id} className="card team-card">
              <AgentAvatar agent={id} size={56} />
              <div>
                <h3>{agent.name}</h3>
                <p>{agent.does}</p>
                <p className="small">
                  <span className="strong">Nunca: </span>
                  {agent.never}
                </p>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
