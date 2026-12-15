import { type FormEvent, useState } from "react";
import { ApiError, errorMessage, unwrap } from "../api/client";
import { apiOrigin } from "../api/config";
import type { BankStatus, Connection, Me, MeUpdate } from "../api/types";
import { useApi, useRuntime } from "../app/context";
import { useResource } from "../app/useResource";
import { useAuth, useMe } from "../auth/AuthProvider";
import {
  ConfirmAction,
  Empty,
  ErrorState,
  Loading,
  PageHeader,
} from "../components/ui";
import { clabeError, cleanClabe } from "../lib/clabe";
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

const BANK: Record<BankStatus, { label: string; tone: string; text: string }> =
  {
    "por-registrar": {
      label: "Por registrar",
      tone: "warn",
      text: "Estamos dando de alta tu CLABE con el banco.",
    },
    registrando: {
      label: "Registrando",
      tone: "warn",
      text: "Estamos dando de alta tu CLABE con el banco.",
    },
    pendiente: {
      label: "En revisión",
      tone: "warn",
      text: "El banco está revisando tu cuenta. Aquí verás cuando cambie.",
    },
    activa: {
      label: "Activa",
      tone: "ok-soft",
      text: "Tus cobros CoDi llegan a esta cuenta.",
    },
    rechazada: {
      label: "Rechazada",
      tone: "bad",
      text: "El banco rechazó la cuenta. Revisa la CLABE y el titular.",
    },
    "pendiente-manual": {
      label: "En revisión",
      tone: "warn",
      text: "Revisamos tu cuenta a mano. Aquí verás cuando cambie.",
    },
  };

type Profile = NonNullable<Me["profile"]>;
type BankInfo = NonNullable<Me["bank"]>;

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
            <dl className="summary">
              <dt>Teléfono (tu cuenta)</dt>
              <dd className="mono">{formatPhone(me.phone)}</dd>
            </dl>
          </section>
        )}
        {me.profile && me.bank && (
          <BankCard profile={me.profile} bank={me.bank} />
        )}
        <Connections />
        <Notifications />
        <Sessions />
        <Memory />
        <section className="card" aria-labelledby="s-salir">
          <h2 id="s-salir">Sesión</h2>
          <p className="muted small">
            {state.status === "operator" && state.mode === "cookie"
              ? "Entraste con la sesión del panel."
              : "Entraste con tu número y un código por WhatsApp."}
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

function ProfileCard({ profile, phone }: { profile: Profile; phone: string }) {
  const api = useApi();
  const { setMe } = useAuth();
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({
    name: profile.name,
    clinic: profile.clinic,
    specialty: profile.specialty ?? "",
    price: String(profile.priceMinor / 100),
    deposit: String(profile.depositMinor / 100),
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const price = parsePesos(form.price);
    const deposit = parsePesos(form.deposit || "0");
    if (form.name.trim().length < 2 || form.clinic.trim().length < 2)
      return setError("Escribe nombre y consultorio.");
    if (price === null || price < 100 || price > 10_000_000)
      return setError("El precio va de $1 a $100,000.");
    if (deposit === null || deposit > price)
      return setError(
        "Revisa el anticipo: no puede ser mayor que la consulta.",
      );
    const body: MeUpdate = {};
    if (form.name.trim() !== profile.name) body.name = form.name.trim();
    if (form.clinic.trim() !== profile.clinic) body.clinic = form.clinic.trim();
    if (form.specialty.trim() !== (profile.specialty ?? ""))
      body.specialty = form.specialty.trim() || null;
    if (price !== profile.priceMinor) body.priceMinor = price;
    if (deposit !== profile.depositMinor) body.depositMinor = deposit;
    if (Object.keys(body).length === 0) return setEditing(false);
    setBusy(true);
    setError(null);
    try {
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
            <dt>Consultorio</dt>
            <dd>{profile.clinic}</dd>
            <dt>Especialidad</dt>
            <dd>{profile.specialty || "—"}</dd>
            <dt>Consulta</dt>
            <dd>{formatMoney(profile.priceMinor)}</dd>
            <dt>Anticipo</dt>
            <dd>
              {profile.depositMinor > 0
                ? formatMoney(profile.depositMinor)
                : "Sin anticipo"}
            </dd>
            <dt>Teléfono (tu cuenta)</dt>
            <dd className="mono">{formatPhone(phone)}</dd>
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
            <span>Consultorio</span>
            <input
              value={form.clinic}
              maxLength={60}
              onChange={set("clinic")}
            />
          </label>
          <label className="field">
            <span>Especialidad</span>
            <input
              value={form.specialty}
              maxLength={40}
              onChange={set("specialty")}
            />
          </label>
          <div className="grid-2">
            <label className="field">
              <span>Consulta ($)</span>
              <input
                value={form.price}
                inputMode="decimal"
                onChange={set("price")}
              />
            </label>
            <label className="field">
              <span>Anticipo ($)</span>
              <input
                value={form.deposit}
                inputMode="decimal"
                onChange={set("deposit")}
              />
            </label>
          </div>
          <p className="hint">El teléfono no se cambia: es tu cuenta.</p>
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

function BankCard({
  profile,
  bank: info,
}: {
  profile: Profile;
  bank: BankInfo;
}) {
  const api = useApi();
  const { setMe } = useAuth();
  const [editing, setEditing] = useState(false);
  const [clabe, setClabe] = useState("");
  const [holder, setHolder] = useState(profile.holder);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bank = BANK[info.status];

  async function submit(event: FormEvent) {
    event.preventDefault();
    const body: MeUpdate = {};
    if (clabe.trim()) {
      const problem = clabeError(clabe);
      if (problem) return setError(problem);
      body.clabe = cleanClabe(clabe);
    }
    if (holder.trim() !== profile.holder) {
      if (holder.trim().length < 2)
        return setError("Escribe el nombre del titular.");
      body.holder = holder.trim();
    }
    if (Object.keys(body).length === 0) return setEditing(false);
    setBusy(true);
    setError(null);
    try {
      setMe(await unwrap(api.PATCH("/me", { body })));
      setEditing(false);
      setClabe("");
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card" aria-labelledby="s-banco">
      <h2 id="s-banco">Cuenta bancaria</h2>
      <p>
        <span className={`badge ${bank.tone}`}>{bank.label}</span>{" "}
        <span className="muted small">{bank.text}</span>
      </p>
      <dl className="summary">
        <dt>CLABE</dt>
        <dd className="mono">{profile.clabeMasked}</dd>
        <dt>Titular</dt>
        <dd>{profile.holder}</dd>
      </dl>
      {!editing ? (
        <button className="btn" type="button" onClick={() => setEditing(true)}>
          Cambiar cuenta
        </button>
      ) : (
        <form onSubmit={submit} noValidate>
          <label className="field">
            <span>CLABE nueva (18 dígitos; vacío = la misma)</span>
            <input
              value={clabe}
              inputMode="numeric"
              maxLength={22}
              autoComplete="off"
              onChange={(e) => setClabe(e.target.value)}
            />
          </label>
          <label className="field">
            <span>Titular</span>
            <input
              value={holder}
              maxLength={80}
              onChange={(e) => setHolder(e.target.value)}
            />
          </label>
          <p className="hint">
            Al cambiarla la volvemos a registrar con el banco. Aquí verás cuando
            cambie su estado.
          </p>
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

const CONNECTION_STATE: Record<Connection["state"], string> = {
  active: "Conectada",
  closing: "Desconectando…",
  invalid: "Hay que volver a conectar",
  disconnected: "Sin conectar",
};

function Connections() {
  const api = useApi();
  const list = useResource(
    (signal) => unwrap(api.GET("/connections", { signal })),
    [api],
  );
  const { state } = useAuth();
  const { mock, cookieCapable } = useRuntime();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [unsupported, setUnsupported] = useState(false);
  // El api solo arranca la autorización con la cookie del panel; con el código
  // por WhatsApp (bearer) responde 501. Se avisa antes, sin abrir ventanas.
  const bearerOnly =
    !mock && state.status === "operator" && state.mode === "bearer";
  const needsPanel = bearerOnly || unsupported;

  async function connect(c: Connection) {
    if (needsPanel) return;
    setBusy(c.provider);
    setError(null);
    // La ventana se abre antes del await para que el navegador no la bloquee.
    const popup = window.open("", "_blank");
    try {
      const { url } = await unwrap(
        api.POST("/connections/{provider}/connect", {
          params: { path: { provider: c.provider } },
        }),
      );
      if (popup) {
        popup.opener = null;
        popup.location.href = url;
      } else window.location.assign(url);
      setTimeout(list.reload, 2000);
    } catch (cause) {
      popup?.close();
      if (cause instanceof ApiError && cause.status === 501)
        setUnsupported(true);
      else setError(errorMessage(cause));
    } finally {
      setBusy(null);
    }
  }

  async function disconnect(c: Connection) {
    setBusy(c.provider);
    setError(null);
    try {
      await unwrap(
        api.POST("/connections/{provider}/disconnect", {
          params: { path: { provider: c.provider } },
        }),
      );
      list.reload();
      setTimeout(list.reload, 2000);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="card" aria-labelledby="s-conexiones">
      <h2 id="s-conexiones">Conexiones</h2>
      {list.loading ? (
        <Loading />
      ) : list.error && !list.data ? (
        <ErrorState error={list.error} onRetry={list.reload} />
      ) : !list.data?.available ? (
        <p className="muted small">
          Las conexiones todavía no están disponibles en tu cuenta.
        </p>
      ) : (
        <ul className="plain">
          {list.data.items.map((c) => (
            <li key={c.provider} className="row between wrap">
              <span>
                <strong>{c.name}</strong>
                <span className="muted small">
                  {" "}
                  · {CONNECTION_STATE[c.state]}
                </span>
                {c.account && (
                  <span className="muted small mono"> · {c.account}</span>
                )}
              </span>
              {c.state === "active" ? (
                <button
                  className="btn ghost"
                  type="button"
                  disabled={busy !== null}
                  onClick={() => disconnect(c)}
                >
                  Desconectar
                </button>
              ) : c.state === "closing" ? null : needsPanel ? null : (
                <button
                  className="btn"
                  type="button"
                  disabled={busy !== null}
                  onClick={() => connect(c)}
                >
                  {c.state === "invalid" ? "Reconectar" : "Conectar"}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {needsPanel &&
        list.data?.available &&
        list.data.items.some(
          (c) => c.state !== "active" && c.state !== "closing",
        ) && (
          <div className="notice" role="status">
            <p>
              Con el código de tu número todavía no se puede conectar Google
              Calendar: esa autorización solo funciona con la sesión del panel
              (entrando con Google).
            </p>
            <p>
              {cookieCapable ? (
                <>
                  Cierra sesión, entra con Google en la pantalla de entrada y
                  conéctalo desde estos mismos Ajustes.
                </>
              ) : (
                <>
                  Abre el panel en{" "}
                  <a href={`${apiOrigin()}/app/ajustes`}>
                    {new URL(apiOrigin()).host}
                  </a>{" "}
                  con tu cuenta de Google y conéctalo en Ajustes.
                </>
              )}
            </p>
          </div>
        )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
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
        <Loading />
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
        <Loading />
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
      <h2 id="s-memoria">Lo que recuerda el asistente</h2>
      {list.loading ? (
        <Loading />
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
