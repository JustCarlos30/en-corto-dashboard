// «Más»: todo lo que no está en el riel (agenda, pacientes, por aprobar,
// cobros, equipo, alma, ajustes…). Nada se quitó: aquí vive todo.
import { Link } from "react-router";
import { useVocab } from "../app/business";
import { useAuth, useMe } from "../auth/AuthProvider";
import { Icon } from "../components/Icon";
import { PageHeader } from "../components/ui";
import { moreMenu } from "../lib/navigation";

export function Mas() {
  const me = useMe();
  const { logout } = useAuth();
  const menu = moreMenu(useVocab());
  return (
    <section aria-labelledby="t-mas">
      <PageHeader title="Más" />
      <h2 id="t-mas" className="sr-only">
        Todo lo demás
      </h2>
      {me.profile && (
        <p className="muted lead">
          {me.profile.name} · {me.profile.clinic}
        </p>
      )}
      {menu.map((section) => (
        <nav key={section.title} aria-label={section.title}>
          <h2 className="section-title">{section.title}</h2>
          <ul className="menu">
            {section.items.map((item) => (
              <li key={item.to + item.label}>
                <Link to={item.to} className="menu-item">
                  <Icon name={item.icon} size={22} />
                  <span>
                    <span className="strong">{item.label}</span>
                    <span className="muted small menu-help">{item.help}</span>
                  </span>
                  <Icon name="flecha" size={18} className="menu-chevron" />
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      ))}
      <div className="row">
        <button
          className="btn ghost"
          type="button"
          onClick={() => void logout()}
        >
          Cerrar sesión
        </button>
      </div>
    </section>
  );
}
