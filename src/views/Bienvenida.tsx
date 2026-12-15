// Después del alta, la plática sigue: El Banco cuenta cómo va el registro de tu
// CLABE, La Agenda ofrece conectar Google Calendar y En Corto explica cómo les
// escribimos a tus pacientes. Son las mismas tarjetas de Conectores y de
// «Deja lista tu cuenta» (/listo, que sigue existiendo).
import { Link } from "react-router";
import { useMe } from "../auth/AuthProvider";
import { AgentAvatar } from "../components/AgentAvatar";
import { BankCard, CalendarCard } from "../components/SetupCards";
import type { AgentId } from "../lib/agents";
import { AGENTS } from "../lib/agents";
import { firstName } from "../lib/onboardingChat";

function Say({ from, children }: { from: AgentId; children: React.ReactNode }) {
  return (
    <div className="say">
      <AgentAvatar agent={from} size={30} />
      <div className="bubble in">
        <p className="bubble-from strong small">{AGENTS[from].name}</p>
        {children}
      </div>
    </div>
  );
}

export function Bienvenida() {
  const me = useMe();
  const name = firstName(me.profile?.name ?? "");
  const bankReady = me.bank?.status === "activa";
  return (
    <section className="onboard" aria-labelledby="t-bienvenida">
      <h1 id="t-bienvenida" className="sr-only">
        Deja lista tu cuenta
      </h1>
      <div className="onboard-log">
        <Say from="encorto">
          <p>
            ¡Listo{name ? `, ${name}` : ""}! Tu cuenta está activa. Dos cosas
            más y quedamos: tu cuenta bancaria y tu calendario. Puedes
            saltarlas; las encuentras después en Conectores.
          </p>
        </Say>
        {me.profile && me.bank && (
          <Say from="banco">
            <p>
              Estoy registrando tu CLABE con el banco para que tus cobros CoDi
              lleguen ahí. Aquí ves cómo va; se actualiza solo.
            </p>
            <div className="bubble-card">
              <BankCard
                profile={me.profile}
                bank={me.bank}
                title="Tu cuenta bancaria"
                id="l-banco"
              />
            </div>
          </Say>
        )}
        <Say from="agenda">
          <p>
            ¿Conectamos tu Google Calendar? Así tus citas aparecen también ahí.
            Es opcional.
          </p>
          <div className="bubble-card">
            <CalendarCard
              title="Tu calendario"
              id="l-calendario"
              from="/bienvenida"
            />
          </div>
        </Say>
        <Say from="encorto">
          <p>
            Tus pacientes no instalan nada: les escribimos por WhatsApp para
            cobrarles con CoDi, recordarles su cita o moverla. Siempre con tu
            sí.
          </p>
        </Say>
      </div>
      <div className="row wrap setup-end">
        <Link className="btn primary" to="/">
          {bankReady ? "Listo, ir al chat" : "Ahora no, ir al chat"}
        </Link>
        <Link className="btn ghost" to="/equipo">
          Conocer a tu equipo
        </Link>
      </div>
      {!bankReady && (
        <p className="hint">
          Mientras tu cuenta no esté activa, los cobros no llegan a tu CLABE. Lo
          verás aquí y en Conectores cuando cambie.
        </p>
      )}
    </section>
  );
}
