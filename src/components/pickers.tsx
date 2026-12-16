// Selectores de los formularios de «Nuevo»: cliente (con búsqueda) y cita.

import { useId, useState } from "react";
import { unwrap } from "../api/client";
import type { Charge, Patient } from "../api/types";
import { useVocab } from "../app/business";
import { useApi } from "../app/context";
import { useDebounced } from "../app/useDebounced";
import { useResource } from "../app/useResource";
import { cap } from "../lib/business";
import { formatDateTime, formatMoney, formatPhone } from "../lib/format";
import { PicksSkeleton } from "./Skeleton";

export function PatientPicker({
  value,
  onChange,
  error,
  inputId,
}: {
  value: Patient | null;
  onChange: (patient: Patient | null) => void;
  error?: string;
  inputId: string;
}) {
  const v = useVocab();
  const api = useApi();
  const [q, setQ] = useState("");
  const query = useDebounced(q.trim());
  const errorId = useId();
  const list = useResource(
    (signal) =>
      value
        ? Promise.resolve(null)
        : unwrap(
            api.GET("/patients", {
              params: { query: { ...(query ? { q: query } : {}), limit: 8 } },
              signal,
            }),
          ),
    [api, query, value],
  );

  if (value) {
    return (
      <div className="field">
        <span>{cap(v.client)}</span>
        <div className="picked">
          <span>
            <strong>{value.alias}</strong>{" "}
            <span className="muted mono">{formatPhone(value.phone)}</span>
          </span>
          <button
            className="btn ghost small"
            type="button"
            onClick={() => {
              setQ("");
              onChange(null);
            }}
          >
            Cambiar
          </button>
        </div>
      </div>
    );
  }

  return (
    <fieldset className="field">
      <legend>{cap(v.client)}</legend>
      <input
        id={inputId}
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Busca por nombre o teléfono"
        aria-label={`Buscar ${v.client}`}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        maxLength={80}
        autoComplete="off"
      />
      {error && (
        <small id={errorId} className="error">
          {error}
        </small>
      )}
      {list.loading ? (
        <PicksSkeleton label={`Buscando ${v.clients}`} />
      ) : list.error && !list.data ? (
        <p className="error" role="alert">
          No pude buscar {v.clients}. Intenta de nuevo.
        </p>
      ) : list.data && list.data.items.length === 0 ? (
        <p className="muted small">
          {query
            ? `Nadie coincide. Agrégalo en ${v.Clients}.`
            : `Todavía no tienes ${v.clients}. Agrégalos en ${v.Clients}.`}
        </p>
      ) : (
        <ul className="picks" aria-label={v.Clients}>
          {list.data?.items.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                className="pick"
                disabled={!p.consent}
                onClick={() => onChange(p)}
              >
                <span>
                  <strong>{p.alias}</strong>{" "}
                  <span className="muted mono">{formatPhone(p.phone)}</span>
                </span>
                {!p.consent && (
                  <span className="badge muted">Sin permiso de cobros</span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </fieldset>
  );
}

function chargeLabel(c: Charge): string {
  return `${formatDateTime(c.appointmentAt)} · ${c.patient.alias} · ${formatMoney(c.amountMinor)}`;
}

/** Una cita (cobro) de la lista, o la que llegó preseleccionada. */
export function ChargePicker({
  charges,
  value,
  onChange,
  error,
  selectId,
  empty,
}: {
  charges: Charge[];
  value: string;
  onChange: (id: string) => void;
  error?: string;
  selectId: string;
  empty: string;
}) {
  const errorId = useId();
  return (
    <div className="field">
      <label htmlFor={selectId}>Cita</label>
      {charges.length === 0 ? (
        <p className="muted small">{empty}</p>
      ) : (
        <select
          id={selectId}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
        >
          <option value="">Elige una cita…</option>
          {charges.map((c) => (
            <option key={c.id} value={c.id}>
              {chargeLabel(c)}
            </option>
          ))}
        </select>
      )}
      {error && (
        <small id={errorId} className="error">
          {error}
        </small>
      )}
    </div>
  );
}
