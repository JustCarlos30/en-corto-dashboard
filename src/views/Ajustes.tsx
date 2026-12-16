import { type FormEvent, useState } from "react";
import { Link } from "react-router";
import { errorMessage, unwrap } from "../api/client";
import type { Me, MeUpdate } from "../api/types";
import { useVocab } from "../app/business";
import { useApi } from "../app/context";
import { useResource } from "../app/useResource";
import { useAuth, useMe } from "../auth/AuthProvider";
import { DepositPicker } from "../components/DepositPicker";
import { BankCard, CalendarCard } from "../components/SetupCards";
import { RowsSkeleton } from "../components/Skeleton";
import { ConfirmAction, Empty, ErrorState, PageHeader } from "../components/ui";
import {
  BUSINESS_OPTIONS,
  type BusinessKind,
  businessOption,
  cap,
  isBusinessKind,
  kindFromSpecialty,
  placeNoun,
  resolveBusinessKind,
  saveBusinessKind,
  theVisit,
} from "../lib/business";
import {
  choiceFromProfile,
  type DepositChoice,
  depositError,
  depositPatch,
  depositSummary,
  depositValues,
} from "../lib/deposit";
import {
  formatDateTime,
  formatMoney,
  formatPhone,
  parsePesos,
} from "../lib/format";
import {
  PUSH_PREFS,
  type PushPrefKey,
  withPrefDefaults,
} from "../lib/notifications";
import {
  UNCONFIRMED_OPTIONS,
  type UnconfirmedHours,
  unconfirmedHelp,
  unconfirmedHours,
} from "../lib/unconfirmed";

type Profile = NonNullable<Me["profile"]>;

export function Ajustes() {
  const { logout, state } = useAuth();
  const me = useMe();
  const [logoutError, setLogoutError] = useState<string | null>(null);

  async function leave() {
    setLogoutError(null);
    try {
      await logout();
    } catch (cause) {
      setLogoutError(errorMessage(cause));
    }
  }
  return (
    <section>
      <PageHeader title="Ajustes" />
      <div className="settings">
        {me.profile ? (
          <ProfileCard profile={me.profile} phone={me.phone} />
        ) : (
          <section className="card" aria-labelledby="s-perfil">
            <h2 id="s-perfil">Perfil</h2>
            <p className="muted small">
              Cuenta de la plataforma: no tiene perfil ni cuenta bancaria
              propia.
            </p>
            {me.phone && (
              <dl className="summary">
                <dt>Teléfono (tu cuenta)</dt>
                <dd className="mono">{formatPhone(me.phone)}</dd>
              </dl>
            )}
          </section>
        )}
        {me.profile && me.bank && (
          <BankCard
            profile={me.profile}
            bank={me.bank}
            canCharge={me.canCharge}
          />
        )}
        <CalendarCard from="/ajustes" />
        <Notifications />
        {me.profile && <UnconfirmedCard />}
        <Sessions />
        <Memory />
        <SoulCard />
        <section className="card" aria-labelledby="s-salir">
          <h2 id="s-salir">Sesión</h2>
          <p className="muted small">
            {state.status === "operator" && state.mode === "cookie"
              ? "Entraste con tu sesión en este navegador."
              : "Entraste con tu cuenta de Google."}
          </p>
          <button className="btn" type="button" onClick={() => void leave()}>
            Cerrar sesión
          </button>
          {logoutError && (
            <p className="error" role="alert">
              {logoutError}
            </p>
          )}
        </section>
      </div>
    </section>
  );
}

function ProfileCard({
  profile,
  phone,
}: {
  profile: Profile;
  phone: string | null;
}) {
  const api = useApi();
  const { setMe } = useAuth();
  const v = useVocab();
  const place = cap(placeNoun(v));
  const kind = resolveBusinessKind(profile.specialty);
  // `specialty` guarda el giro; si es texto libre de antes («Nutrición»), se
  // enseña aparte para no perderlo.
  const freeSpecialty =
    profile.specialty &&
    !BUSINESS_OPTIONS.some((o) => o.specialty === profile.specialty)
      ? profile.specialty
      : "";
  const [editing, setEditing] = useState(false);
  const [formKind, setFormKind] = useState<BusinessKind | "">(kind ?? "");
  const [form, setForm] = useState({
    name: profile.name,
    clinic: profile.clinic,
    specialty: profile.specialty ?? "",
    price: String(profile.priceMinor / 100),
  });
  const [deposit, setDeposit] = useState<DepositChoice>(() =>
    choiceFromProfile(profile),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const price = parsePesos(form.price);
    if (form.name.trim().length < 2 || form.clinic.trim().length < 2)
      return setError(`Escribe tu nombre y el de ${v.place}.`);
    if (price === null || price < 100 || price > 10_000_000)
      return setError("El precio va de $1 a $100,000.");
    const depositIssue = depositError(deposit, price);
    if (depositIssue) return setError(depositIssue);
    const body: MeUpdate = {};
    if (form.name.trim() !== profile.name) body.name = form.name.trim();
    if (form.clinic.trim() !== profile.clinic) body.clinic = form.clinic.trim();
    if (formKind && formKind !== kindFromSpecialty(profile.specialty))
      body.specialty = businessOption(formKind).specialty;
    else if (form.specialty.trim() !== (profile.specialty ?? ""))
      body.specialty = form.specialty.trim() || null;
    if (price !== profile.priceMinor) body.priceMinor = price;
    Object.assign(body, depositPatch(depositValues(deposit), profile));
    if (Object.keys(body).length === 0) return setEditing(false);
    setBusy(true);
    setError(null);
    try {
      if (formKind) saveBusinessKind(formKind);
      setMe(await unwrap(api.PATCH("/me", { body })));
      setEditing(false);
      setSaved(true);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  const set = (key: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  return (
    <section className="card" aria-labelledby="s-perfil">
      <h2 id="s-perfil">Perfil</h2>
      {!editing ? (
        <>
          <dl className="summary">
            <dt>Nombre</dt>
            <dd>{profile.name}</dd>
            <dt>{place}</dt>
            <dd>{profile.clinic}</dd>
            <dt>Tipo de negocio</dt>
            <dd>{kind ? businessOption(kind).label : "—"}</dd>
            {freeSpecialty && (
              <>
                <dt>Especialidad</dt>
                <dd>{freeSpecialty}</dd>
              </>
            )}
            <dt>Precio por {v.visit}</dt>
            <dd>{formatMoney(profile.priceMinor)}</dd>
            <dt>Anticipo</dt>
            <dd>{depositSummary(profile, profile.priceMinor)}</dd>
            {phone && (
              <>
                <dt>Teléfono (tu cuenta)</dt>
                <dd className="mono">{formatPhone(phone)}</dd>
              </>
            )}
          </dl>
          {saved && (
            <p className="notice" role="status">
              Perfil guardado.
            </p>
          )}
          <button
            className="btn"
            type="button"
            onClick={() => setEditing(true)}
          >
            Editar
          </button>
        </>
      ) : (
        <form onSubmit={submit} noValidate>
          <label className="field">
            <span>Nombre</span>
            <input value={form.name} maxLength={60} onChange={set("name")} />
          </label>
          <label className="field">
            <span>{place}</span>
            <input
              value={form.clinic}
              maxLength={60}
              onChange={set("clinic")}
            />
          </label>
          <label className="field">
            <span>Tipo de negocio</span>
            <select
              value={formKind}
              onChange={(e) =>
                setFormKind(
                  isBusinessKind(e.target.value) ? e.target.value : "",
                )
              }
            >
              {!kind && <option value="">Sin elegir</option>}
              {BUSINESS_OPTIONS.map((o) => (
                <option key={o.kind} value={o.kind}>
                  {o.label}
                </option>
              ))}
            </select>
            <span className="hint">
              Cambia cómo te hablan la app y la web: {v.clients}, {v.visit}s.
            </span>
          </label>
          {freeSpecialty && (
            <label className="field">
              <span>Especialidad</span>
              <input
                value={form.specialty}
                maxLength={40}
                onChange={set("specialty")}
              />
            </label>
          )}
          <label className="field">
            <span>Precio por {v.visit} ($)</span>
            <input
              value={form.price}
              inputMode="decimal"
              onChange={set("price")}
            />
          </label>
          <div className="field">
            <span id="perfil-anticipo">
              Anticipo para apartar {theVisit(v)}
            </span>
            <DepositPicker
              legend={`Anticipo para apartar ${theVisit(v)}`}
              client={v.client}
              visit={v.visit}
              value={deposit}
              onChange={setDeposit}
              priceMinor={(() => {
                const p = parsePesos(form.price);
                return p !== null && p >= 100 ? p : null;
              })()}
            />
          </div>
          {phone && (
            <p className="hint">El teléfono no se cambia: es tu cuenta.</p>
          )}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <div className="row">
            <button className="btn primary" type="submit" disabled={busy}>
              {busy ? "Guardando…" : "Guardar"}
            </button>
            <button
              className="btn ghost"
              type="button"
              onClick={() => setEditing(false)}
            >
              Cancelar
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

function Notifications() {
  const api = useApi();
  const prefs = useResource(
    (signal) => unwrap(api.GET("/notifications/preferences", { signal })),
    [api],
  );
  const [error, setError] = useState<string | null>(null);

  async function toggle(key: PushPrefKey, value: boolean) {
    setError(null);
    const previous = prefs.data;
    if (!previous) return;
    // Se manda el juego completo (con las omisiones del contrato): el
    // contrato acepta cualquier subconjunto.
    const next = { ...withPrefDefaults(previous), [key]: value };
    prefs.setData(() => next);
    try {
      const updated = await unwrap(
        api.PATCH("/notifications/preferences", { body: next }),
      );
      prefs.setData(() => updated);
    } catch (cause) {
      prefs.setData(() => previous);
      setError(errorMessage(cause));
    }
  }

  return (
    <section className="card" aria-labelledby="s-avisos">
      <h2 id="s-avisos">Avisos push</h2>
      <p className="muted small">
        Lo que te llega al teléfono con la app de En Corto. Aplica a todos tus
        dispositivos.
      </p>
      {prefs.loading ? (
        <RowsSkeleton label="Cargando tus avisos" rows={3} action={false} />
      ) : prefs.error && !prefs.data ? (
        <ErrorState error={prefs.error} onRetry={prefs.reload} />
      ) : (
        <fieldset className="plain">
          <legend className="sr-only">Qué avisos recibes</legend>
          {PUSH_PREFS.map(({ key, label, help }) => (
            <label key={key} className="check">
              <input
                type="checkbox"
                checked={withPrefDefaults(prefs.data)[key]}
                onChange={(e) => toggle(key, e.target.checked)}
              />
              <span>
                {label} <span className="muted small">· {help}</span>
              </span>
            </label>
          ))}
        </fieldset>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

/** «Avisarme de citas sin confirmar» (D30): optimista, con vuelta atrás si el servidor lo rechaza. */
function UnconfirmedCard() {
  const v = useVocab();
  const api = useApi();
  const { setMe } = useAuth();
  const me = useMe();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const current = unconfirmedHours(me);

  async function choose(hours: UnconfirmedHours) {
    if (busy || hours === current) return;
    setError(null);
    setBusy(true);
    setMe({ ...me, unconfirmedAlertHours: hours });
    try {
      setMe(
        await unwrap(
          api.PATCH("/me", { body: { unconfirmedAlertHours: hours } }),
        ),
      );
    } catch (cause) {
      setMe(me);
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card" aria-labelledby="s-sin-confirmar">
      <h2 id="s-sin-confirmar">Citas sin confirmar</h2>
      <fieldset className="plain">
        <legend>Avisarme de citas sin confirmar</legend>
        <p className="muted small">{unconfirmedHelp(v.client)}</p>
        {UNCONFIRMED_OPTIONS.map((o) => (
          <label key={o.value} className="check">
            <input
              type="radio"
              name="unconfirmed-hours"
              checked={current === o.value}
              disabled={busy}
              onChange={() => void choose(o.value)}
            />
            <span>{o.label}</span>
          </label>
        ))}
      </fieldset>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

function Sessions() {
  const api = useApi();
  const { logout } = useAuth();
  const list = useResource(
    (signal) => unwrap(api.GET("/auth/sessions", { signal })),
    [api],
  );
  const [error, setError] = useState<string | null>(null);

  async function revoke(id: string, current: boolean) {
    setError(null);
    if (current) {
      try {
        return await logout();
      } catch (cause) {
        return setError(errorMessage(cause));
      }
    }
    try {
      await unwrap(
        api.DELETE("/auth/sessions/{id}", { params: { path: { id } } }),
      );
      list.reload();
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }

  return (
    <section className="card" aria-labelledby="s-sesiones">
      <h2 id="s-sesiones">Sesiones abiertas</h2>
      {list.loading ? (
        <RowsSkeleton label="Cargando sesiones" rows={2} />
      ) : list.error && !list.data ? (
        <ErrorState error={list.error} onRetry={list.reload} />
      ) : list.data?.items.length === 0 ? (
        <p className="muted small">No hay sesiones de la app.</p>
      ) : (
        <ul className="plain">
          {list.data?.items.map((s) => (
            <li key={s.id} className="row between wrap">
              <span>
                <strong>{s.label ?? "Dispositivo"}</strong>
                {s.current && <span className="badge ok-soft">Esta</span>}
                <span className="muted small">
                  {" "}
                  · último uso {formatDateTime(s.lastUsedAt)}
                </span>
              </span>
              {s.current ? (
                <button
                  className="btn ghost"
                  type="button"
                  onClick={() => revoke(s.id, true)}
                >
                  Cerrar esta
                </button>
              ) : (
                <ConfirmAction
                  label="Cerrar"
                  prompt={`¿Cerrar la sesión de ${s.label ?? "ese dispositivo"}?`}
                  confirmLabel="Sí, cerrar"
                  busyLabel="Cerrando…"
                  onConfirm={() => revoke(s.id, false)}
                />
              )}
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

function Memory() {
  const api = useApi();
  const list = useResource(
    (signal) => unwrap(api.GET("/memory", { signal })),
    [api],
  );
  const [error, setError] = useState<string | null>(null);

  async function forget(id: string) {
    setError(null);
    try {
      await unwrap(api.DELETE("/memory/{id}", { params: { path: { id } } }));
      list.setData(
        (current) =>
          current && {
            ...current,
            items: current.items.filter((m) => m.id !== id),
          },
      );
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }

  return (
    <section className="card" aria-labelledby="s-memoria">
      <h2 id="s-memoria">Lo que recuerda tu equipo</h2>
      {list.loading ? (
        <RowsSkeleton label="Cargando lo que recuerda tu equipo" rows={2} />
      ) : list.error && !list.data ? (
        <ErrorState error={list.error} onRetry={list.reload} />
      ) : !list.data?.available ? (
        <p className="muted small">
          La memoria no está disponible en tu cuenta.
        </p>
      ) : list.data.items.length === 0 ? (
        <Empty title="No recuerda nada todavía.">
          Solo guarda lo que tú apruebas.
        </Empty>
      ) : (
        <ul className="plain">
          {list.data.items.map((m) => (
            <li key={m.id} className="row between wrap">
              <span>
                <strong>{m.subject}:</strong> {m.fact}
                <span className="muted small">
                  {" "}
                  · {formatDateTime(m.approvedAt)}
                </span>
              </span>
              <ConfirmAction
                label="Olvidar"
                prompt={`¿Olvidar «${m.subject}»?`}
                confirmLabel="Sí, olvidar"
                busyLabel="Olvidando…"
                onConfirm={() => forget(m.id)}
              />
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

function SoulCard() {
  const v = useVocab();
  return (
    <section className="card" aria-labelledby="s-alma">
      <h2 id="s-alma">El alma de tu equipo</h2>
      <p className="muted small">
        Cómo trabaja y cómo le habla tu equipo a tus {v.clients}: voz, trato,
        presentación y reglas.
      </p>
      <Link className="btn soul-card-link" to="/alma">
        Abrir el alma de tu equipo
      </Link>
    </section>
  );
}
