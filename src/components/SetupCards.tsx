// Cuenta bancaria y calendario: la línea de estado de la CLABE (la misma en la
// bienvenida, Conectores y Ajustes) y las tarjetas de Conectores y Ajustes.
import { type FormEvent, useEffect, useState } from "react";
import { ApiError, errorMessage, unwrap } from "../api/client";
import type { Connection, Me, MeUpdate } from "../api/types";
import { useCalendar } from "../app/calendar";
import { useApi } from "../app/context";
import { useResource } from "../app/useResource";
import { useAuth } from "../auth/AuthProvider";
import { bankView, chargeMode, TEST_MODE_TITLE } from "../lib/bank";
import { clabeError, cleanClabe } from "../lib/clabe";
import { RowsSkeleton } from "./Skeleton";
import { CHARGE_BLOCKED_TEXT, ErrorState } from "./ui";

type Profile = NonNullable<Me["profile"]>;
type BankInfo = NonNullable<Me["bank"]>;

/** «CLABE •••• 7198 · Activándose» y, debajo, qué pasa mientras. */
export function BankLine({
  clabeMasked,
  bank,
  canCharge,
}: {
  clabeMasked: string;
  bank: BankInfo;
  /** Con él (Ajustes) se dice si está en modo prueba o si no se cobra. */
  canCharge?: boolean;
}) {
  const view = bankView(bank.status, bank.message);
  const mode = canCharge === undefined ? null : chargeMode({ canCharge, bank });
  return (
    <div className="bank-line" role="status">
      <p className="bank-line-main">
        CLABE <span className="mono">{clabeMasked}</span>{" "}
        <span aria-hidden="true">·</span>{" "}
        <span className={`badge ${view.tone}`}>{view.label}</span>
      </p>
      {view.detail && <p className="bank-line-detail">{view.detail}</p>}
      {mode === "test" && (
        <p className="bank-line-detail">
          <strong>{TEST_MODE_TITLE}:</strong> tus cobros CoDi llegan a una
          cuenta de prueba de En Corto. Usa montos chicos para probar el cobro
          por QR y por notificación.
        </p>
      )}
      {mode === "blocked" && (
        <p className="bank-line-detail">{CHARGE_BLOCKED_TEXT}</p>
      )}
    </div>
  );
}

/** «Reintentar registro» de una cuenta rechazada (POST /me/bank/retry). */
export function useBankRetry() {
  const api = useApi();
  const { setMe } = useAuth();
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function retry() {
    setRetrying(true);
    setError(null);
    try {
      setMe(await unwrap(api.POST("/me/bank/retry")));
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 409) {
        // Cambió mientras la veías: se vuelve a leer para mostrar el estado de ahora.
        try {
          setMe(await unwrap(api.GET("/me")));
        } catch {
          // el estado se actualiza solo con el siguiente aviso
        }
        setError(
          "Ya no se puede reintentar: el estado de tu cuenta cambió. Revisa lo que dice arriba.",
        );
      } else setError(errorMessage(cause));
    } finally {
      setRetrying(false);
    }
  }
  return { retry, retrying, error, setError };
}

export function BankCard({
  profile,
  bank: info,
  title = "Cuenta bancaria",
  id = "s-banco",
  canCharge,
}: {
  profile: Profile;
  bank: BankInfo;
  title?: string;
  id?: string;
  canCharge?: boolean;
}) {
  const api = useApi();
  const { setMe } = useAuth();
  const [editing, setEditing] = useState(false);
  const [clabe, setClabe] = useState("");
  const [holder, setHolder] = useState(profile.holder);
  const [busy, setBusy] = useState(false);
  const { retry, retrying, error, setError } = useBankRetry();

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
    <section className="card" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      <BankLine
        clabeMasked={profile.clabeMasked}
        bank={info}
        canCharge={canCharge}
      />
      <dl className="summary">
        <dt>Titular</dt>
        <dd>{profile.holder}</dd>
      </dl>
      {!editing ? (
        <div className="row wrap">
          {info.canRetry && (
            <button
              className="btn primary"
              type="button"
              disabled={retrying}
              onClick={() => void retry()}
            >
              {retrying ? "Reintentando…" : "Reintentar registro"}
            </button>
          )}
          <button
            className="btn"
            type="button"
            onClick={() => setEditing(true)}
          >
            {info.status === "rechazada" ? "Corregir CLABE" : "Cambiar cuenta"}
          </button>
        </div>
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
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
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

export const PHASE_TEXT = {
  opening: "Abriendo Google…",
  waiting: "Termina la autorización en la ventana de Google.",
  completing: "Terminando la conexión…",
} as const;

export function CalendarCard({
  title = "Conexiones",
  id = "s-conexiones",
  from,
  intro,
}: {
  title?: string;
  id?: string;
  /** Ruta a la que volver si Google regresa en esta misma pestaña. */
  from: string;
  intro?: string;
}) {
  const api = useApi();
  const flow = useCalendar();
  const list = useResource(
    (signal) => unwrap(api.GET("/connections", { signal })),
    [api],
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = list.reload;

  useEffect(() => {
    if (flow.version > 0) reload();
  }, [flow.version, reload]);

  const working = flow.phase !== "idle";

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
    <section className="card" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      {intro && <p className="muted small">{intro}</p>}
      {list.loading ? (
        <RowsSkeleton label="Cargando conexiones" rows={2} />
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
                  disabled={busy !== null || working}
                  onClick={() => disconnect(c)}
                >
                  Desconectar
                </button>
              ) : c.state === "closing" ? null : (
                <button
                  className="btn"
                  type="button"
                  disabled={busy !== null || working}
                  onClick={() => void flow.start(c.provider, from)}
                >
                  {flow.phase === "opening"
                    ? "Abriendo…"
                    : c.state === "invalid"
                      ? "Reconectar"
                      : "Conectar"}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {flow.phase !== "idle" && (
        <p className="notice" role="status">
          {PHASE_TEXT[flow.phase]}
        </p>
      )}
      {flow.message && (
        <p
          className={flow.message.tone === "error" ? "error" : "notice"}
          role={flow.message.tone === "error" ? "alert" : "status"}
        >
          {flow.message.text}{" "}
          <button
            className="btn ghost small"
            type="button"
            onClick={flow.dismiss}
          >
            Entendido
          </button>
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
