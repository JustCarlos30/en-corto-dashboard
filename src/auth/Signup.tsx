// Alta desde el dashboard (sesión `signup`): borrador → resumen → «Sí».
// La CLABE se revisa aquí (dígito verificador) y otra vez en el backend.
import { type FormEvent, useEffect, useState } from "react";
import { errorMessage, unwrap } from "../api/client";
import type { SignupDraft } from "../api/types";
import { useApi } from "../app/context";
import { usePageTitle } from "../app/usePageTitle";
import { Loading } from "../components/ui";
import { clabeError, cleanClabe } from "../lib/clabe";
import { formatMoney, parsePesos } from "../lib/format";
import { markOnboarding } from "../lib/onboarding";
import { useAuth } from "./AuthProvider";

interface Form {
  name: string;
  clinic: string;
  specialty: string;
  price: string;
  deposit: string;
  clabe: string;
  holder: string;
}

const EMPTY: Form = {
  name: "",
  clinic: "",
  specialty: "",
  price: "",
  deposit: "0",
  clabe: "",
  holder: "",
};

type Errors = Partial<Record<keyof Form, string>>;

export function validateSignup(form: Form): Errors {
  const errors: Errors = {};
  if (form.name.trim().length < 2) errors.name = "Escribe tu nombre.";
  if (form.clinic.trim().length < 2)
    errors.clinic = "Escribe el nombre del consultorio.";
  if (form.specialty.length > 40) errors.specialty = "Hasta 40 letras.";
  const price = parsePesos(form.price);
  if (price === null || price < 100 || price > 10_000_000)
    errors.price = "Escribe un precio entre $1 y $100,000.";
  const deposit = parsePesos(form.deposit || "0");
  if (deposit === null) errors.deposit = "Escribe el anticipo en pesos (o 0).";
  else if (price !== null && deposit > price)
    errors.deposit = "El anticipo no puede ser mayor que la consulta.";
  const clabe = clabeError(form.clabe);
  if (clabe) errors.clabe = clabe;
  if (form.holder.trim().length < 2)
    errors.holder = "Escribe el nombre del titular.";
  return errors;
}

export function Signup() {
  usePageTitle("Crear tu cuenta");
  const api = useApi();
  const { finishSignup, logout } = useAuth();
  const [form, setForm] = useState<Form>(EMPTY);
  const [errors, setErrors] = useState<Errors>({});
  const [draft, setDraft] = useState<SignupDraft | null>(null);
  const [stage, setStage] = useState<"loading" | "form" | "summary">("loading");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    unwrap(api.GET("/signup/draft"))
      .then((result) => {
        if (result.draft) {
          setDraft(result.draft);
          setForm((f) => ({
            ...f,
            name: result.draft?.name ?? "",
            clinic: result.draft?.clinic ?? "",
            specialty: result.draft?.specialty ?? "",
            price: String((result.draft?.priceMinor ?? 0) / 100),
            deposit: String((result.draft?.depositMinor ?? 0) / 100),
            holder: result.draft?.holder ?? "",
          }));
          setStage("summary");
        } else setStage("form");
      })
      .catch((cause) => {
        setError(errorMessage(cause));
        setStage("form");
      });
  }, [api]);

  const set = (key: keyof Form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  async function save(event: FormEvent) {
    event.preventDefault();
    const found = validateSignup(form);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    setBusy(true);
    setError(null);
    try {
      const result = await unwrap(
        api.PUT("/signup/draft", {
          body: {
            name: form.name.trim(),
            clinic: form.clinic.trim(),
            ...(form.specialty.trim()
              ? { specialty: form.specialty.trim() }
              : {}),
            priceMinor: parsePesos(form.price) ?? 0,
            depositMinor: parsePesos(form.deposit || "0") ?? 0,
            clabe: cleanClabe(form.clabe),
            holder: form.holder.trim(),
          },
        }),
      );
      setDraft(result.draft);
      setStage("summary");
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      await unwrap(api.POST("/signup/confirm"));
      markOnboarding();
      await finishSignup();
    } catch (cause) {
      setError(errorMessage(cause));
      setBusy(false);
    }
  }

  if (stage === "loading") return <Loading label="Cargando tu alta" />;

  const field = (
    key: keyof Form,
    label: string,
    props: Record<string, unknown> = {},
  ) => (
    <label className="field">
      <span>{label}</span>
      <input
        value={form[key]}
        onChange={set(key)}
        aria-invalid={errors[key] ? true : undefined}
        aria-describedby={errors[key] ? `err-${key}` : undefined}
        {...props}
      />
      {errors[key] && (
        <small id={`err-${key}`} className="error">
          {errors[key]}
        </small>
      )}
    </label>
  );

  return (
    <main className="auth">
      <div className="auth-card wide">
        <p className="brand">En Corto</p>
        {stage === "form" || !draft ? (
          <form onSubmit={save} noValidate>
            <h1>Da de alta tu consultorio</h1>
            <p className="muted">
              Con esto cobras por CoDi a tu CLABE. Nada se activa hasta que
              confirmes.
            </p>
            {field("name", "Tu nombre", {
              autoComplete: "name",
              maxLength: 60,
            })}
            {field("clinic", "Consultorio", { maxLength: 60 })}
            {field("specialty", "Especialidad (opcional)", { maxLength: 40 })}
            <div className="grid-2">
              {field("price", "Precio de la consulta (pesos)", {
                inputMode: "decimal",
              })}
              {field("deposit", "Anticipo (pesos)", {
                inputMode: "decimal",
                placeholder: "Déjalo vacío si no pides anticipo",
              })}
            </div>
            {field("clabe", "CLABE (18 dígitos)", {
              inputMode: "numeric",
              autoComplete: "off",
              maxLength: 22,
            })}
            {field("holder", "Titular de la cuenta", { maxLength: 80 })}
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <button className="btn primary block" type="submit" disabled={busy}>
              {busy ? "Guardando…" : "Revisar"}
            </button>
          </form>
        ) : (
          <div>
            <h1>¿Todo bien?</h1>
            <p className="muted">
              Así queda tu cuenta. Al confirmar registramos tu CLABE con el
              banco y después te ayudo a dejarla lista.
            </p>
            <dl className="summary">
              <dt>Nombre</dt>
              <dd>{draft.name}</dd>
              <dt>Consultorio</dt>
              <dd>{draft.clinic}</dd>
              {draft.specialty && (
                <>
                  <dt>Especialidad</dt>
                  <dd>{draft.specialty}</dd>
                </>
              )}
              <dt>Consulta</dt>
              <dd>{formatMoney(draft.priceMinor)}</dd>
              <dt>Anticipo</dt>
              <dd>
                {draft.depositMinor > 0
                  ? formatMoney(draft.depositMinor)
                  : "Sin anticipo"}
              </dd>
              <dt>CLABE</dt>
              <dd className="mono">{draft.clabeMasked}</dd>
              <dt>Titular</dt>
              <dd>{draft.holder}</dd>
            </dl>
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <div className="row">
              <button
                className="btn primary"
                type="button"
                onClick={confirm}
                disabled={busy}
              >
                {busy ? "Activando…" : "Sí, activar mi cuenta"}
              </button>
              <button
                className="btn"
                type="button"
                onClick={() => setStage("form")}
                disabled={busy}
              >
                Corregir
              </button>
            </div>
          </div>
        )}
        <button
          className="btn ghost"
          type="button"
          onClick={() => void logout()}
        >
          Salir
        </button>
      </div>
    </main>
  );
}
