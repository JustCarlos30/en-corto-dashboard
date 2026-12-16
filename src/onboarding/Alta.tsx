// El alta (sesión `signup`): un paso por pantalla y al final «Revisa y
// activa». Lo que lleva se guarda en este navegador después de cada paso (menos
// la CLABE completa) y al volver retoma en el primer paso que falta. Al activar:
// PUT /signup/draft → POST /signup/confirm, como siempre.
import {
  type FormEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { errorMessage, unwrap } from "../api/client";
import { useApi } from "../app/context";
import { usePageTitle } from "../app/usePageTitle";
import { useAuth } from "../auth/AuthProvider";
import { DepositPicker } from "../components/DepositPicker";
import { BrandMark, Icon } from "../components/Icon";
import { FormSkeleton } from "../components/Skeleton";
import { BUSINESS_OPTIONS, saveBusinessKind, vocab } from "../lib/business";
import { formatMoney, parsePesos } from "../lib/format";
import { markOnboarding } from "../lib/onboarding";
import {
  ALTA_COPY,
  type AltaForm,
  type AltaStep,
  clabeCount,
  clabeSupport,
  clearAlta,
  depositReview,
  draftBody,
  EMPTY_ALTA,
  FIELD_STEPS,
  type FieldStep,
  firstMissing,
  holderOf,
  kindLabel,
  loadAlta,
  maskClabe,
  mergeDraft,
  nextStep,
  previousStep,
  reviewLabels,
  saveAlta,
  stepCopy,
  stepError,
  stepNumber,
  yesHolder,
} from "../lib/signup";

const C = ALTA_COPY;

function ExitConfirm({
  onExit,
  onStay,
}: {
  onExit: () => void;
  onStay: () => void;
}) {
  const stay = useRef<HTMLButtonElement>(null);
  useEffect(() => stay.current?.focus(), []);
  return (
    <div
      className="alta-exit"
      role="alertdialog"
      aria-labelledby="alta-exit-q"
      onKeyDown={(e) => {
        if (e.key === "Escape") onStay();
      }}
    >
      <p id="alta-exit-q">{C.exitPrompt}</p>
      <div className="row">
        <button className="btn ghost" type="button" onClick={onExit}>
          {C.exitConfirm}
        </button>
        <button
          ref={stay}
          className="btn primary"
          type="button"
          onClick={onStay}
        >
          {C.exitCancel}
        </button>
      </div>
    </div>
  );
}

function Field({
  id,
  error,
  children,
  hint,
}: {
  id: string;
  error: string | null;
  children: ReactNode;
  hint?: ReactNode;
}) {
  return (
    <div className="alta-field">
      {children}
      {hint}
      {error && (
        <p id={`${id}-error`} className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export function Alta() {
  usePageTitle("Crear tu cuenta");
  const api = useApi();
  const { finishSignup, logout } = useAuth();
  const [form, setForm] = useState<AltaForm>(EMPTY_ALTA);
  const [step, setStep] = useState<AltaStep | "loading">("loading");
  // Al cambiar algo desde la revisión, «Continuar» regresa a la revisión.
  const [fromReview, setFromReview] = useState(false);
  const [fieldErr, setFieldErr] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const titleRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const local = loadAlta();
    unwrap(api.GET("/signup/draft"))
      .then((result) => {
        const merged = result.draft ? mergeDraft(local, result.draft) : local;
        setForm(merged);
        setStep(firstMissing(merged));
      })
      .catch(() => {
        // Sin borrador del servidor se sigue con lo guardado aquí.
        setForm(local);
        setStep(firstMissing(local));
      });
  }, [api]);

  useEffect(() => {
    if (step === "review") titleRef.current?.focus();
  }, [step]);

  function go(next: AltaStep) {
    setFieldErr(null);
    setError(null);
    setStep(next);
  }

  function update(patch: Partial<AltaForm>) {
    setForm((f) => ({ ...f, ...patch }));
    setFieldErr(null);
  }

  function advance(current: FieldStep, value: AltaForm = form) {
    const problem = stepError(current, value);
    if (problem) {
      setFieldErr(problem);
      return;
    }
    saveAlta(value);
    const target = fromReview ? "review" : nextStep(current);
    setFromReview(false);
    go(target === "review" ? firstMissing(value) : target);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (step === "loading" || step === "review" || busy) return;
    advance(step);
  }

  function back() {
    if (step === "loading" || step === "review") return;
    if (fromReview) {
      setFromReview(false);
      go("review");
      return;
    }
    const prev = previousStep(step);
    if (prev) go(prev);
  }

  function change(target: FieldStep) {
    setFromReview(true);
    go(target);
  }

  async function activate() {
    setBusy(true);
    setError(null);
    try {
      if (form.kind) saveBusinessKind(form.kind);
      await unwrap(api.PUT("/signup/draft", { body: draftBody(form) }));
      await unwrap(api.POST("/signup/confirm"));
      clearAlta();
      markOnboarding();
      await finishSignup();
    } catch (cause) {
      setError(errorMessage(cause));
      setBusy(false);
    }
  }

  const count = step !== "loading" && step !== "review" ? stepNumber(step) : 0;
  const progress = step === "review" ? 1 : count / FIELD_STEPS.length;
  const showBack =
    step !== "loading" && step !== "review" && (count > 1 || fromReview);
  const errId = fieldErr ? "alta-input-error" : undefined;
  const copy =
    step !== "loading" && step !== "review" ? stepCopy(step, form.kind) : null;
  const labels = reviewLabels(form.kind);

  return (
    <div className="alta-screen">
      <header className="alta-top">
        {showBack ? (
          <button
            className="btn ghost icon-btn"
            type="button"
            aria-label={C.back}
            onClick={back}
          >
            <Icon name="atras" size={22} />
          </button>
        ) : (
          <span className="alta-brand" aria-hidden="true">
            <BrandMark size={32} />
          </span>
        )}
        {step !== "loading" && (
          <div className="alta-progress">
            <div
              className="alta-bar"
              role="progressbar"
              aria-label="Avance del alta"
              aria-valuemin={0}
              aria-valuemax={FIELD_STEPS.length}
              aria-valuenow={step === "review" ? FIELD_STEPS.length : count}
            >
              <span style={{ transform: `scaleX(${progress})` }} />
            </div>
            {count > 0 && (
              <span className="alta-count">
                {count} de {FIELD_STEPS.length}
              </span>
            )}
          </div>
        )}
        <button
          className="btn ghost"
          type="button"
          aria-expanded={asking}
          onClick={() => setAsking(true)}
        >
          {C.exit}
        </button>
      </header>
      {asking && (
        <ExitConfirm
          onExit={() => void logout()}
          onStay={() => setAsking(false)}
        />
      )}
      <main className="alta" id="contenido">
        {step === "loading" ? (
          <FormSkeleton label="Cargando tu alta" fields={1} card={false} />
        ) : step === "review" ? (
          <div className="alta-step" key="review">
            <h1 ref={titleRef} tabIndex={-1} id="alta-title">
              {C.review.title}
            </h1>
            <dl className="alta-review">
              {(
                [
                  ["name", labels.name, form.name],
                  ["kind", labels.kind, kindLabel(form.kind)],
                  ["clinic", labels.clinic, form.clinic],
                  [
                    "price",
                    labels.price,
                    formatMoney(parsePesos(form.price) ?? 0),
                  ],
                  ["deposit", labels.deposit, depositReview(form)],
                  ["clabe", labels.clabe, maskClabe(form.clabe)],
                  ["holder", labels.holder, holderOf(form)],
                ] as const
              ).map(([key, label, value]) => (
                <div key={key} className="alta-row">
                  <dt>{label}</dt>
                  <dd className={key === "clabe" ? "mono" : undefined}>
                    {value}
                  </dd>
                  <dd className="alta-row-action">
                    <button
                      className="btn ghost small"
                      type="button"
                      aria-label={`${C.review.change} ${label === label.toUpperCase() ? label : label.toLowerCase()}`}
                      disabled={busy}
                      onClick={() => change(key)}
                    >
                      {C.review.change}
                    </button>
                  </dd>
                </div>
              ))}
            </dl>
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <button
              className="btn primary big block"
              type="button"
              disabled={busy}
              onClick={() => void activate()}
            >
              {busy ? C.review.activating : C.review.activate}
            </button>
            <p className="hint alta-note">{C.review.note}</p>
          </div>
        ) : (
          <form
            className="alta-step"
            key={step}
            onSubmit={submit}
            noValidate
            aria-labelledby="alta-title"
          >
            <h1 id="alta-title">{copy?.title}</h1>
            {step !== "holder" && (
              <p className="alta-support">
                {step === "clabe"
                  ? clabeSupport(form.clabeMasked)
                  : copy?.support}
              </p>
            )}

            {step === "name" && (
              <Field id="alta-input" error={fieldErr}>
                <input
                  id="alta-input"
                  className="alta-input"
                  // biome-ignore lint/a11y/noAutofocus: un campo por pantalla.
                  autoFocus
                  aria-labelledby="alta-title"
                  aria-invalid={fieldErr ? true : undefined}
                  aria-describedby={errId}
                  value={form.name}
                  placeholder={copy?.placeholder}
                  autoComplete="name"
                  maxLength={60}
                  onChange={(e) => update({ name: e.target.value })}
                />
              </Field>
            )}
            {step === "kind" && (
              <>
                <div className="alta-choices">
                  {BUSINESS_OPTIONS.map((o) => (
                    <button
                      key={o.kind}
                      className="alta-choice"
                      type="button"
                      aria-pressed={form.kind === o.kind}
                      onClick={() => {
                        const next = { ...form, kind: o.kind };
                        setForm(next);
                        advance("kind", next);
                      }}
                    >
                      <span className="alta-choice-label">{o.label}</span>
                      <span className="alta-choice-detail">{o.examples}</span>
                    </button>
                  ))}
                </div>
                {fieldErr && (
                  <p id="alta-input-error" className="error" role="alert">
                    {fieldErr}
                  </p>
                )}
              </>
            )}
            {step === "clinic" && (
              <Field id="alta-input" error={fieldErr}>
                <input
                  id="alta-input"
                  className="alta-input"
                  // biome-ignore lint/a11y/noAutofocus: un campo por pantalla.
                  autoFocus
                  aria-labelledby="alta-title"
                  aria-invalid={fieldErr ? true : undefined}
                  aria-describedby={errId}
                  value={form.clinic}
                  placeholder={copy?.placeholder}
                  autoComplete="organization"
                  maxLength={60}
                  onChange={(e) => update({ clinic: e.target.value })}
                />
              </Field>
            )}
            {step === "price" && (
              <Field id="alta-input" error={fieldErr}>
                <div className="alta-money">
                  <span aria-hidden="true">$</span>
                  <input
                    id="alta-input"
                    className="alta-input"
                    // biome-ignore lint/a11y/noAutofocus: un campo por pantalla.
                    autoFocus
                    aria-labelledby="alta-title"
                    aria-invalid={fieldErr ? true : undefined}
                    aria-describedby={errId}
                    value={form.price}
                    inputMode="decimal"
                    autoComplete="off"
                    maxLength={12}
                    onChange={(e) => update({ price: e.target.value })}
                  />
                  <span aria-hidden="true">MXN</span>
                </div>
              </Field>
            )}
            {step === "deposit" && (
              <DepositPicker
                big
                legend={copy?.title ?? ""}
                value={form.deposit}
                onChange={(deposit) => update({ deposit })}
                priceMinor={
                  stepError("price", form) ? null : parsePesos(form.price)
                }
                client={vocab(form.kind).client}
                visit={vocab(form.kind).visit}
                error={fieldErr}
              />
            )}
            {step === "clabe" && (
              <Field
                id="alta-input"
                error={fieldErr}
                hint={
                  <p id="alta-clabe-count" className="alta-counter">
                    {clabeCount(form.clabe)}
                  </p>
                }
              >
                <input
                  id="alta-input"
                  className="alta-input mono"
                  // biome-ignore lint/a11y/noAutofocus: un campo por pantalla.
                  autoFocus
                  aria-labelledby="alta-title"
                  aria-invalid={fieldErr ? true : undefined}
                  aria-describedby={
                    errId ? `alta-clabe-count ${errId}` : "alta-clabe-count"
                  }
                  value={form.clabe}
                  placeholder={copy?.placeholder}
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={22}
                  onChange={(e) => update({ clabe: e.target.value })}
                />
              </Field>
            )}
            {step === "holder" && (
              <>
                <div className="alta-choices">
                  <button
                    className="alta-choice"
                    type="button"
                    aria-pressed={form.holderSelf === true}
                    onClick={() => {
                      const next = { ...form, holderSelf: true };
                      setForm(next);
                      advance("holder", next);
                    }}
                  >
                    {yesHolder(form.name)}
                  </button>
                  <button
                    className="alta-choice"
                    type="button"
                    aria-pressed={form.holderSelf === false}
                    onClick={() => update({ holderSelf: false })}
                  >
                    {C.holder.no}
                  </button>
                </div>
                {form.holderSelf === false ? (
                  <Field id="alta-input" error={fieldErr}>
                    <label className="alta-label" htmlFor="alta-input">
                      {C.holder.otherLabel}
                    </label>
                    <input
                      id="alta-input"
                      className="alta-input"
                      // biome-ignore lint/a11y/noAutofocus: aparece al elegir «No».
                      autoFocus
                      aria-invalid={fieldErr ? true : undefined}
                      aria-describedby={errId}
                      value={form.holder}
                      autoComplete="off"
                      maxLength={80}
                      onChange={(e) => update({ holder: e.target.value })}
                    />
                  </Field>
                ) : (
                  fieldErr && (
                    <p id="alta-input-error" className="error" role="alert">
                      {fieldErr}
                    </p>
                  )
                )}
              </>
            )}
            {step !== "kind" &&
              (step !== "holder" || form.holderSelf === false) && (
                <button className="btn primary big block" type="submit">
                  {C.next}
                </button>
              )}
          </form>
        )}
      </main>
    </div>
  );
}
