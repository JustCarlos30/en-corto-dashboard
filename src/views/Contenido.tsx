// Creación de contenido: próximamente. Una frase honesta y nada que finja
// funcionar.
import { AgentAvatar } from "../components/AgentAvatar";
import { PageHeader } from "../components/ui";

export function Contenido() {
  return (
    <section aria-labelledby="t-contenido">
      <PageHeader title="Creación de contenido">
        <span className="badge muted">Próximamente</span>
      </PageHeader>
      <h2 id="t-contenido" className="sr-only">
        Todavía no disponible
      </h2>
      <div className="soon-hero">
        <AgentAvatar agent="encorto" size={64} face="lee" />
        <p className="lead">
          Pronto tu equipo te ayudará a escribir publicaciones y mensajes para
          tus redes; todavía no hace nada.
        </p>
      </div>
    </section>
  );
}
