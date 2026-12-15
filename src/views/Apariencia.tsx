// Apariencia: tema oscuro, claro o el del sistema. Se guarda en este navegador.
import { useTheme } from "../app/theme";
import { Icon, type IconName } from "../components/Icon";
import { PageHeader } from "../components/ui";
import { THEME_PREFS, type ThemePref } from "../lib/theme";

const ICON: Record<ThemePref, IconName> = {
  system: "pantalla",
  dark: "luna",
  light: "sol",
};

export function Apariencia() {
  const { pref, scheme, setPref } = useTheme();
  return (
    <section aria-labelledby="t-apariencia">
      <PageHeader title="Apariencia" />
      <p className="muted lead">Elige cómo se ve En Corto en este navegador.</p>
      <fieldset className="theme-picker">
        <legend id="t-apariencia" className="strong">
          Tema
        </legend>
        {THEME_PREFS.map((t) => (
          <label key={t.value} className="choice theme-choice">
            <input
              type="radio"
              name="tema"
              value={t.value}
              checked={pref === t.value}
              onChange={() => setPref(t.value)}
            />
            <Icon name={ICON[t.value]} size={22} />
            <span>
              <span className="strong">{t.label}</span>
              <span className="choice-sample">{t.help}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <p className="hint" role="status">
        Ahora se ve en {scheme === "light" ? "claro" : "oscuro"}. Se guarda solo
        en este navegador.
      </p>
    </section>
  );
}
