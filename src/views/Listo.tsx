// Después del alta: dos cosas que dejan la cuenta usable (CLABE y calendario).
// Se puede saltar; todo esto también vive en Ajustes.
import { Link } from "react-router";
import { useMe } from "../auth/AuthProvider";
import { BankCard, CalendarCard } from "../components/SetupCards";
import { PageHeader } from "../components/ui";

export function Listo() {
  const me = useMe();
  if (!me.profile || !me.bank) {
    return (
      <section>
        <PageHeader title="Deja lista tu cuenta" />
        <p className="muted lead">
          Esta cuenta no tiene perfil propio: no hay nada que dejar listo.
        </p>
        <Link className="btn primary" to="/">
          Ir al chat
        </Link>
      </section>
    );
  }
  const bankReady = me.bank.status === "activa";
  return (
    <section aria-labelledby="t-listo">
      <PageHeader title="Deja lista tu cuenta" />
      <h2 id="t-listo" className="sr-only">
        Cuenta bancaria y calendario
      </h2>
      <p className="muted lead">
        Dos pasos y tu cuenta queda lista. Puedes saltarlos: los encuentras
        después en Conectores.
      </p>
      <div className="settings">
        <BankCard
          profile={me.profile}
          bank={me.bank}
          title="Tu cuenta bancaria"
          id="l-banco"
        />
        <CalendarCard
          title="Tu calendario"
          id="l-calendario"
          from="/listo"
          intro="Opcional. Conecta Google Calendar para que tus citas aparezcan también ahí."
        />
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
          Mientras tu cuenta no esté activa, los cobros no llegan a tu CLABE.
          Aquí y en Ajustes verás cuándo cambie.
        </p>
      )}
    </section>
  );
}
