import { type FormEvent, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { errorMessage, unwrap } from "../api/client";
import type { Patient } from "../api/types";
import { useVocab } from "../app/business";
import { useApi } from "../app/context";
import { useDebounced } from "../app/useDebounced";
import { useResource } from "../app/useResource";
import { Process, ProcessRow } from "../components/Process";
import { DetailSkeleton, ListSkeleton, Spinner } from "../components/Skeleton";
import { Empty, ErrorState, PageHeader, StatusBadge } from "../components/ui";
import { cap, NEUTRAL, theVisit, type Vocab } from "../lib/business";
import {
  formatDateTime,
  formatMoney,
  formatPhone,
  plural,
} from "../lib/format";
import {
  ALIAS_MAX,
  IMPORT_MAX,
  type ImportRow,
  normPhone,
  parseImport,
  rowProblem,
} from "../lib/patients";

const PAGE = 50;

/** Lo que quedó registrado al agregar un paciente a mano. */
interface Registered {
  name: string;
  consent: boolean;
  at: string;
}

/** El mensaje del chat después de agregar al cliente desde «Cobra tu primera cita». */
export function firstChargeText(
  alias: string,
  v: Pick<Vocab, "visit"> = NEUTRAL,
): string {
  return `Cóbrale a ${alias.trim()} ${theVisit(v)} de hoy`;
}

export function Pacientes() {
  const v = useVocab();
  const api = useApi();
  const navigate = useNavigate();
  // `?nuevo=1` abre «Agregar»; con `luego=cobrar`, al guardar va al chat con el cobro escrito.
  const [params] = useSearchParams();
  const thenCharge = params.get("luego") === "cobrar";
  const [q, setQ] = useState("");
  const [panel, setPanel] = useState<"none" | "add" | "import">(() =>
    params.get("nuevo") === "1" ? "add" : "none",
  );
  const [notice, setNotice] = useState<string | null>(null);
  // El último paciente que se registró a mano, para enseñarlo paso por paso.
  const [registered, setRegistered] = useState<Registered | null>(null);
  const query = useDebounced(q.trim());
  const [extra, setExtra] = useState<{
    items: Patient[];
    cursor: string | null;
  } | null>(null);
  const [moreError, setMoreError] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const request = (cursor?: string) => ({
    ...(query ? { q: query } : {}),
    ...(cursor ? { cursor } : {}),
    limit: PAGE,
  });
  const list = useResource(
    (signal) => {
      setExtra(null);
      setMoreError(null);
      return unwrap(
        api.GET("/patients", { params: { query: request() }, signal }),
      );
    },
    [api, query],
  );
  const items = [...(list.data?.items ?? []), ...(extra?.items ?? [])];
  const nextCursor = extra ? extra.cursor : (list.data?.nextCursor ?? null);

  async function more() {
    if (!nextCursor) return;
    setLoadingMore(true);
    setMoreError(null);
    try {
      const page = await unwrap(
        api.GET("/patients", { params: { query: request(nextCursor) } }),
      );
      setExtra((prev) => ({
        items: [...(prev?.items ?? []), ...page.items],
        cursor: page.nextCursor,
      }));
    } catch (cause) {
      setMoreError(errorMessage(cause));
    } finally {
      setLoadingMore(false);
    }
  }

  const saved = (text: string, alias?: string, added?: Registered) => {
    if (thenCharge && alias) {
      navigate(`/?texto=${encodeURIComponent(firstChargeText(alias, v))}`);
      return;
    }
    setPanel("none");
    setRegistered(added ?? null);
    setNotice(added ? null : text);
    list.reload();
  };

  return (
    <section>
      <PageHeader title={v.Clients}>
        <button
          className="btn"
          type="button"
          aria-expanded={panel === "add"}
          onClick={() => setPanel(panel === "add" ? "none" : "add")}
        >
          Agregar
        </button>
        <button
          className="btn"
          type="button"
          aria-expanded={panel === "import"}
          onClick={() => setPanel(panel === "import" ? "none" : "import")}
        >
          Importar lista
        </button>
      </PageHeader>
      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}
      {registered && (
        <div className="card registered" role="status">
          <Process label={`Registro del ${v.client}`}>
            <ProcessRow
              agent="quien"
              text={`Registró a ${registered.name}`}
              note={formatDateTime(registered.at)}
              tone="ok"
            />
            <ProcessRow
              text={
                registered.consent
                  ? "Aceptó recibir mensajes y cobros"
                  : "Sin permiso: no se le escribe ni se le cobra"
              }
              note={registered.consent ? "Así lo declaraste tú" : null}
              tone={registered.consent ? "ok" : "off"}
            />
            <ProcessRow text="No le escribimos nada" tone="ok" />
          </Process>
          {registered.consent && (
            <Link
              className="btn"
              to={`/?texto=${encodeURIComponent(firstChargeText(registered.name, v))}`}
            >
              Cobrarle a {registered.name.split(" ")[0]}
            </Link>
          )}
        </div>
      )}
      {panel === "add" && (
        <AddPatient onSaved={saved} onCancel={() => setPanel("none")} />
      )}
      {panel === "import" && (
        <ImportPatients onSaved={saved} onCancel={() => setPanel("none")} />
      )}

      <label className="field search">
        <span className="sr-only">Buscar {v.client}</span>
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Buscar por nombre o teléfono"
          maxLength={80}
        />
      </label>

      {list.loading ? (
        <ListSkeleton
          label={`Cargando ${v.clients}`}
          lead="none"
          trailing={["badge"]}
          rows={6}
        />
      ) : list.error && !list.data ? (
        <ErrorState error={list.error} onRetry={list.reload} />
      ) : items.length === 0 ? (
        <Empty
          title={
            query
              ? "Nadie coincide con esa búsqueda."
              : `Todavía no tienes ${v.clients}.`
          }
        >
          {!query &&
            "Agrégalos uno por uno o pega tu lista de Excel o contactos."}
        </Empty>
      ) : (
        <>
          <ul
            className="list"
            aria-label={v.Clients}
            aria-busy={list.refreshing}
          >
            {items.map((p) => (
              <li key={p.id}>
                <Link to={`/pacientes/${p.id}`} className="list-row">
                  <span className="who">
                    <strong>{p.alias}</strong>
                    <span className="muted mono">{formatPhone(p.phone)}</span>
                  </span>
                  <span className={`badge ${p.consent ? "ok-soft" : "muted"}`}>
                    {p.consent ? "Acepta cobros" : "Sin permiso"}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {nextCursor && (
            <button
              className="btn block"
              type="button"
              onClick={more}
              disabled={loadingMore}
              aria-busy={loadingMore}
            >
              {loadingMore ? (
                <>
                  <Spinner /> Cargando…
                </>
              ) : (
                "Cargar más"
              )}
            </button>
          )}
          {moreError && (
            <p className="error" role="alert">
              {moreError}
            </p>
          )}
        </>
      )}
    </section>
  );
}

function AddPatient({
  onSaved,
  onCancel,
}: {
  onSaved: (text: string, alias?: string, added?: Registered) => void;
  onCancel: () => void;
}) {
  const v = useVocab();
  const api = useApi();
  const [alias, setAlias] = useState("");
  const [phone, setPhone] = useState("");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const normalized = normPhone(phone);
    if (!alias.trim()) return setError("Escribe el nombre.");
    if (!normalized) return setError("El teléfono debe tener 10 dígitos.");
    setBusy(true);
    setError(null);
    try {
      const result = await unwrap(
        api.POST("/patients", {
          body: {
            patients: [{ alias: alias.trim(), phone: normalized, consent }],
          },
        }),
      );
      onSaved(
        result.saved
          ? `${cap(v.client)} guardado.`
          : `Ese teléfono ya estaba en tus ${v.clients}.`,
        alias.trim(),
        result.saved
          ? { name: alias.trim(), consent, at: new Date().toISOString() }
          : undefined,
      );
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="card form"
      onSubmit={submit}
      noValidate
      aria-label={`Agregar ${v.client}`}
    >
      <div className="grid-2">
        <label className="field">
          <span>Nombre</span>
          <input
            // biome-ignore lint/a11y/noAutofocus: se abre al pedir «Agregar».
            autoFocus
            value={alias}
            maxLength={ALIAS_MAX}
            onChange={(e) => setAlias(e.target.value)}
            autoComplete="off"
          />
        </label>
        <label className="field">
          <span>Teléfono (10 dígitos)</span>
          <input
            value={phone}
            inputMode="tel"
            maxLength={20}
            onChange={(e) => setPhone(e.target.value)}
            autoComplete="off"
          />
        </label>
      </div>
      <label className="check">
        <input
          type="checkbox"
          checked={consent}
          onChange={(e) => setConsent(e.target.checked)}
        />
        Aceptó recibir cobros y recordatorios por WhatsApp
      </label>
      <p className="hint">
        Sin consentimiento no se le puede cobrar ni escribir. Guardar no le
        manda nada.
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
        <button className="btn ghost" type="button" onClick={onCancel}>
          Cancelar
        </button>
      </div>
    </form>
  );
}

function ImportPatients({
  onSaved,
  onCancel,
}: {
  onSaved: (text: string) => void;
  onCancel: () => void;
}) {
  const v = useVocab();
  const api = useApi();
  const [text, setText] = useState("");
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const problems = rows.map(rowProblem);
  const toFix = problems.filter(Boolean).length;

  function review() {
    const parsed = parseImport(text);
    setRows(parsed);
    setError(parsed.length ? null : `No encontré ${v.clients} en el texto.`);
  }

  function update(index: number, patch: Partial<ImportRow>) {
    setRows((list) =>
      list.map((r, i) => (i === index ? { ...r, ...patch } : r)),
    );
  }

  async function save() {
    if (toFix > 0)
      return setError(
        `Corrige ${plural(toFix, "fila", "filas")} antes de guardar.`,
      );
    setBusy(true);
    setError(null);
    try {
      const result = await unwrap(
        api.POST("/patients", {
          body: {
            patients: rows.map((r) => ({
              alias: r.alias.trim(),
              phone: normPhone(r.phone) ?? "",
              consent: r.consent,
            })),
          },
        }),
      );
      onSaved(
        `Guardé ${plural(result.saved, v.client, v.clients)}${result.skipped ? `; ${result.skipped} ya existían` : ""}.`,
      );
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="card form"
      aria-label={`Importar ${v.clients}`}
      role="group"
    >
      <label className="field">
        <span>
          Pega una línea por {v.client}: nombre y teléfono, en cualquier orden
          (hasta {IMPORT_MAX}).
        </span>
        <textarea
          rows={6}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={"Ana López, 55 1234 5678\nLuis Peña 348-133-2885"}
        />
      </label>
      <div className="row">
        <button className="btn primary" type="button" onClick={review}>
          Revisar
        </button>
        <button className="btn ghost" type="button" onClick={onCancel}>
          Cancelar
        </button>
      </div>
      {rows.length > 0 && (
        <>
          <p className="hint" role="status">
            {plural(
              rows.length,
              `${v.client} detectado`,
              `${v.clients} detectados`,
            )}
            {toFix ? `, ${toFix} por corregir.` : ". Revisa antes de guardar."}
          </p>
          <label className="check">
            <input
              type="checkbox"
              checked={rows.every((r) => r.consent)}
              onChange={(e) =>
                setRows((list) =>
                  list.map((r) => ({ ...r, consent: e.target.checked })),
                )
              }
            />
            Todos aceptaron cobros y recordatorios
          </label>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th scope="col">Nombre</th>
                  <th scope="col">Teléfono</th>
                  <th scope="col">Acepta</th>
                  <th scope="col">
                    <span className="sr-only">Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: filas editables sin id propio.
                  <tr key={i} className={problems[i] ? "invalid" : ""}>
                    <td>
                      <input
                        aria-label={`Nombre, fila ${i + 1}`}
                        value={r.alias}
                        maxLength={ALIAS_MAX}
                        onChange={(e) => update(i, { alias: e.target.value })}
                      />
                    </td>
                    <td>
                      <input
                        aria-label={`Teléfono, fila ${i + 1}`}
                        inputMode="tel"
                        value={r.phone}
                        onChange={(e) => update(i, { phone: e.target.value })}
                      />
                      {problems[i] && (
                        <small className="error">{problems[i]}</small>
                      )}
                    </td>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`Acepta cobros, fila ${i + 1}`}
                        checked={r.consent}
                        onChange={(e) =>
                          update(i, { consent: e.target.checked })
                        }
                      />
                    </td>
                    <td>
                      <button
                        className="btn ghost small"
                        type="button"
                        onClick={() =>
                          setRows((list) => list.filter((_, j) => j !== i))
                        }
                      >
                        Quitar
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button
            className="btn primary"
            type="button"
            onClick={save}
            disabled={busy}
          >
            {busy ? "Guardando…" : `Guardar ${rows.length}`}
          </button>
        </>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export function PacienteDetalle() {
  const v = useVocab();
  const { id = "" } = useParams();
  const api = useApi();
  const patient = useResource(
    (signal) =>
      unwrap(api.GET("/patients/{id}", { params: { path: { id } }, signal })),
    [api, id],
  );
  const p = patient.data;
  return (
    <section>
      <p>
        <Link to="/pacientes" className="back">
          ← {v.Clients}
        </Link>
      </p>
      {patient.loading ? (
        <DetailSkeleton label={`Cargando ${v.client}`} />
      ) : patient.error && !p ? (
        <ErrorState error={patient.error} onRetry={patient.reload} />
      ) : p ? (
        <>
          <PageHeader title={p.alias}>
            {p.consent && (
              <>
                <Link
                  className="btn primary"
                  to={`/nuevo?tipo=cobrar&paciente=${p.id}`}
                >
                  Cobrar
                </Link>
                <Link className="btn" to={`/nuevo?tipo=cita&paciente=${p.id}`}>
                  Nueva cita
                </Link>
                <Link
                  className="btn"
                  to={`/nuevo?tipo=mensaje&paciente=${p.id}`}
                >
                  Escribirle
                </Link>
              </>
            )}
          </PageHeader>
          <dl className="summary card">
            <dt>Teléfono</dt>
            <dd className="mono">{formatPhone(p.phone)}</dd>
            <dt>Cobros y mensajes</dt>
            <dd>
              {p.consent
                ? "Aceptó"
                : "Sin permiso: no se le puede cobrar ni escribir"}
            </dd>
            <dt>Recordatorios</dt>
            <dd>{p.reminders ? "Sí" : "No"}</dd>
            <dt>Pagos confirmados</dt>
            <dd>{p.stats.verifiedPayments ?? 0}</dd>
            <dt>Faltó</dt>
            <dd>{p.stats.missed ?? 0}</dd>
          </dl>
          <h2 className="section-title">Historial</h2>
          {p.charges.length === 0 ? (
            <Empty title="Sin cobros todavía." />
          ) : (
            <ul className="list" aria-label="Historial de cobros">
              {p.charges.map((c) => (
                <li key={c.id}>
                  <Link to={`/cobros/${c.id}`} className="list-row">
                    <span className="time small">
                      {formatDateTime(c.appointmentAt)}
                    </span>
                    <span className="who">
                      <span>{c.concept}</span>
                    </span>
                    <span className="amount">{formatMoney(c.amountMinor)}</span>
                    <StatusBadge
                      status={c.status}
                      attendanceOnly={c.attendanceOnly}
                    />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : null}
    </section>
  );
}
