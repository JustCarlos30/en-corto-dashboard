// «El alma de tu equipo»: cómo trabaja y habla tu equipo. Voz, trato,
// presentación y reglas. Cambia cómo redacta y propone; no cambia que tú
// apruebas todo.

import { type FormEvent, useId, useState } from "react";
import { Link } from "react-router";
import { errorMessage, unwrap } from "../api/client";
import type { Soul, SoulInput } from "../api/types";
import { useVocab } from "../app/business";
import { useApi } from "../app/context";
import { useResource } from "../app/useResource";
import { FormSkeleton } from "../components/Skeleton";
import { ErrorState, PageHeader } from "../components/ui";
import {
  countRules,
  INTRODUCTION_MAX,
  normalizeSoul,
  RULE_EXAMPLES,
  RULES_MAX,
  sameSoul,
  sampleMessage,
  soulNotDeployed,
  TREATMENTS,
  VOICES,
  validateSoul,
} from "../lib/soul";

const NOT_YET =
  "El alma de tu equipo todavía no está disponible. Vuelve a intentarlo más adelante.";

export function Alma() {
  const v = useVocab();
  const api = useApi();
  const soul = useResource(
    (signal) => unwrap(api.GET("/soul", { signal })),
    [api],
  );
  return (
    <section aria-labelledby="t-alma">
      <PageHeader title="El alma de tu equipo" />
      <h2 id="t-alma" className="sr-only">
        Cómo trabaja y habla tu equipo
      </h2>
      <p className="muted lead">
        Aquí defines cómo trabaja y cómo le habla tu equipo a tus {v.clients}.
        Cambia cómo redacta y cómo propone; lo apruebas tú, como siempre.
      </p>
      {soul.loading ? (
        <FormSkeleton
          label="Cargando cómo trabaja tu equipo"
          fields={3}
          card={false}
        />
      ) : soul.error && !soul.data ? (
        soulNotDeployed(soul.error) ? (
          <p className="notice" role="status">
            {NOT_YET}
          </p>
        ) : (
          <ErrorState error={soul.error} onRetry={soul.reload} />
        )
      ) : soul.data ? (
        <SoulForm
          initial={soul.data}
          onSave={(input) => unwrap(api.PUT("/soul", { body: input }))}
        />
      ) : null}
      <Limits />
    </section>
  );
}

function Limits() {
  return (
    <section className="card soul-limits" aria-labelledby="a-limites">
      <h2 id="a-limites">Lo que el alma no cambia</h2>
      <ul>
        <li>Tú apruebas todo antes de que salga.</li>
        <li>
          Los mensajes fijos de WhatsApp (recordatorio y cobro) se quedan como
          están.
        </li>
        <li>Un pago solo se confirma cuando lo confirma el banco.</li>
      </ul>
      <p className="small">
        <Link to="/equipo">Ver a tu equipo</Link>
      </p>
    </section>
  );
}

type SaveState = "idle" | "saving" | "saved" | "error";

export function SoulForm({
  initial,
  onSave,
}: {
  initial: Soul;
  onSave: (input: SoulInput) => Promise<Soul>;
}) {
  const v = useVocab();
  const [saved, setSaved] = useState<Soul>(initial);
  const [form, setForm] = useState<SoulInput>(initial);
  const [status, setStatus] = useState<SaveState>("idle");
  const [error, setError] = useState<string | null>(null);
  const ids = useId();

  const errors = validateSoul(form);
  const invalid = Boolean(errors.introduction || errors.rules);
  const dirty = !sameSoul(form, saved);
  const busy = status === "saving";

  function edit(patch: Partial<SoulInput>) {
    setForm((f) => ({ ...f, ...patch }));
    if (status !== "saving") setStatus("idle");
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!dirty || invalid || busy) return;
    setStatus("saving");
    setError(null);
    try {
      const next = await onSave(normalizeSoul(form));
      setSaved(next);
      setForm(next);
      setStatus("saved");
    } catch (cause) {
      setError(soulNotDeployed(cause) ? NOT_YET : errorMessage(cause));
      setStatus("error");
    }
  }

  const rulesCount = countRules(form.rules);
  const introLeft = INTRODUCTION_MAX - form.introduction.length;
  const rulesLeft = RULES_MAX - form.rules.length;

  return (
    <div className="soul-layout">
      <form className="card soul-form" onSubmit={submit} noValidate>
        <fieldset className="plain choices">
          <legend>Voz</legend>
          <p className="hint">
            Cómo suena tu equipo cuando le escribe a un {v.client}.
          </p>
          {VOICES.map((v) => (
            <label key={v.id} className="choice">
              <input
                type="radio"
                name={`${ids}-voz`}
                checked={form.voice === v.id}
                onChange={() => edit({ voice: v.id })}
              />
              <span>
                <span className="strong">{v.label}</span>
                <span className="muted small"> · {v.help}</span>
                <span className="choice-sample">
                  «{sampleMessage(v.id, form.treatment)}»
                </span>
              </span>
            </label>
          ))}
        </fieldset>

        <fieldset className="plain choices">
          <legend>Trato</legend>
          <p className="hint">Cómo le habla a tu {v.client}.</p>
          <div className="row wrap">
            {TREATMENTS.map((t) => (
              <label key={t.id} className="choice inline">
                <input
                  type="radio"
                  name={`${ids}-trato`}
                  checked={form.treatment === t.id}
                  onChange={() => edit({ treatment: t.id })}
                />
                <span className="strong">{t.label}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <div className="field">
          <label htmlFor={`${ids}-intro`}>
            <span>Presentación de {v.place}</span>
          </label>
          <input
            id={`${ids}-intro`}
            value={form.introduction}
            aria-invalid={Boolean(errors.introduction)}
            aria-describedby={`${ids}-intro-n`}
            placeholder={`Soy el equipo de ${v.placeExample}…`}
            onChange={(e) => edit({ introduction: e.target.value })}
          />
          <span
            id={`${ids}-intro-n`}
            className={`counter${errors.introduction ? " over" : ""}`}
          >
            {errors.introduction ??
              `${form.introduction.length}/${INTRODUCTION_MAX} · quedan ${introLeft}`}
          </span>
        </div>

        <div className="field">
          <label htmlFor={`${ids}-rules`}>
            <span>Reglas de trabajo</span>
          </label>
          <textarea
            id={`${ids}-rules`}
            rows={5}
            value={form.rules}
            aria-invalid={Boolean(errors.rules)}
            aria-describedby={`${ids}-rules-h ${ids}-rules-n`}
            placeholder={RULE_EXAMPLES.join("\n")}
            onChange={(e) => edit({ rules: e.target.value })}
          />
          <span id={`${ids}-rules-h`} className="hint">
            Una por línea. Tu equipo las tiene en cuenta al proponer.
          </span>
          <span
            id={`${ids}-rules-n`}
            className={`counter${errors.rules ? " over" : ""}`}
          >
            {errors.rules ??
              `${form.rules.length}/${RULES_MAX} · quedan ${rulesLeft}${
                rulesCount
                  ? ` · ${rulesCount} ${rulesCount === 1 ? "regla" : "reglas"}`
                  : ""
              }`}
          </span>
        </div>

        <div className="row wrap">
          <button
            className="btn primary"
            type="submit"
            disabled={!dirty || invalid || busy}
          >
            {busy ? "Guardando…" : "Guardar"}
          </button>
          <span className="save-state" role="status">
            {status === "saved" && !dirty
              ? "Guardado."
              : dirty && status !== "error"
                ? "Cambios sin guardar."
                : ""}
          </span>
        </div>
        {status === "error" && error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </form>

      <aside className="card soul-preview" aria-labelledby="a-ejemplo">
        <h2 id="a-ejemplo">
          Ejemplo <span className="badge muted">Texto de muestra</span>
        </h2>
        <p className="muted small">
          Así sonaría un mensaje a un {v.client}. No sale de ningún modelo: es
          un texto fijo que cambia con tu voz y tu trato.
        </p>
        <div className="soul-bubble" aria-live="polite">
          <p>{sampleMessage(form.voice, form.treatment)}</p>
          {form.introduction.trim() && (
            <p className="soul-sign">{form.introduction.trim()}</p>
          )}
        </div>
      </aside>
    </div>
  );
}
