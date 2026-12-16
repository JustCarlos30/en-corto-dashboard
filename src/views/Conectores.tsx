// Conectores: con qué trabaja tu equipo. El banco (CoDi) y Google Calendar con
// su estado real (/me y /connections), WhatsApp como información (así le
// escribimos a tus pacientes) y lo que viene, marcado «Próximamente».

import { useVocab } from "../app/business";
import { useMe } from "../auth/AuthProvider";
import { Icon, type IconName } from "../components/Icon";
import { BankCard, CalendarCard } from "../components/SetupCards";
import { PageHeader } from "../components/ui";
import { NEUTRAL, type Vocab } from "../lib/business";

const soon = (
  v: Pick<Vocab, "client" | "clients"> = NEUTRAL,
): { name: string; icon: IconName; text: string }[] => [
  {
    name: "Gmail",
    icon: "correo",
    text: `Para que tu equipo lea los correos de tus ${v.clients}.`,
  },
  {
    name: "Google Drive",
    icon: "drive",
    text: `Para guardar documentos de cada ${v.client}.`,
  },
  {
    name: "Outlook Calendar",
    icon: "calendario",
    text: "Para quien lleva su agenda en Outlook.",
  },
];

export function Conectores() {
  const v = useVocab();
  const me = useMe();
  return (
    <section aria-labelledby="t-conectores">
      <PageHeader title="Conectores" />
      <h2 id="t-conectores" className="sr-only">
        Con qué trabaja tu equipo
      </h2>
      <p className="muted lead">
        Con qué trabaja tu equipo. Conectar algo no hace que se mueva nada solo:
        todo sigue pasando por tu aprobación.
      </p>
      <div className="settings">
        {me.profile && me.bank ? (
          <BankCard
            profile={me.profile}
            bank={me.bank}
            title="Cuenta bancaria para CoDi"
            id="c-banco"
          />
        ) : (
          <section className="card" aria-labelledby="c-banco">
            <h2 id="c-banco">Cuenta bancaria para CoDi</h2>
            <p className="muted small">
              Esta cuenta no tiene perfil propio: los cobros llegan a la cuenta
              del negocio que la administra.
            </p>
          </section>
        )}
        <CalendarCard
          title="Google Calendar"
          id="c-calendario"
          from="/conectores"
          intro="Tus citas aparecen también en tu calendario. La Agenda solo crea o mueve una cita cuando tú lo apruebas."
        />
        <section className="card" aria-labelledby="c-whatsapp">
          <h2 id="c-whatsapp">
            <Icon name="mensajes" size={20} /> WhatsApp con tus {v.clients}
          </h2>
          <p className="small">
            <span className="badge ok-soft">Incluido</span>{" "}
            {me.channel === "propio"
              ? `Tus ${v.clients} reciben los mensajes desde tu propio número.`
              : `Tus ${v.clients} reciben los mensajes desde el número de En Corto.`}
          </p>
          <p className="muted small">
            Ellos no instalan nada: les llega el cobro CoDi, sus recordatorios y
            pueden pedir otro horario. Solo les escribimos si dieron permiso, y
            nunca sin tu sí. No hay nada que conectar aquí.
          </p>
        </section>
      </div>
      <h2 className="section-title">Próximamente</h2>
      <ul className="soon-grid">
        {soon(v).map((s) => (
          <li key={s.name} className="card soon">
            <Icon name={s.icon} size={22} />
            <div>
              <p className="strong">
                {s.name} <span className="badge muted">Próximamente</span>
              </p>
              <p className="muted small">{s.text}</p>
            </div>
          </li>
        ))}
      </ul>
      <p className="hint">
        Todavía no se pueden conectar: ninguno está activo en tu cuenta.
      </p>
    </section>
  );
}
