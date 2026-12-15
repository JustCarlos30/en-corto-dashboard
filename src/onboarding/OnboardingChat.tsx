// El alta como plática (sesión `signup`): En Corto se presenta, explica qué es
// y pide los datos uno por uno; El Banco pide la CLABE. Por dentro es el mismo
// alta: GET/PUT /signup/draft y POST /signup/confirm, con las mismas reglas del
// formulario. El formulario de siempre (auth/Signup.tsx) sigue a un clic.
import { type FormEvent, useEffect, useRef, useState } from "react";
import { errorMessage, unwrap } from "../api/client";
import type { SignupDraft } from "../api/types";
import { useApi } from "../app/context";
import { usePageTitle } from "../app/usePageTitle";
import { useAuth } from "../auth/AuthProvider";
import { Signup } from "../auth/Signup";
import { AgentAvatar } from "../components/AgentAvatar";
import { BrandMark, Icon } from "../components/Icon";
import { Loading } from "../components/ui";
import { AGENT_ORDER, AGENTS } from "../lib/agents";
import { formatMoney } from "../lib/format";
import { markOnboarding } from "../lib/onboarding";
import {
  type ChatStep,
  draftBody,
  EMPTY_FORM,
  type FieldStep,
  fieldError,
  formFromDraft,
  type Line,
  nextStep,
  type SignupForm,
  STEP_SPECS,
  transcript,
} from "../lib/onboardingChat";

function TeamCard() {
  return (
    <ul className="team-strip" aria-label="Tu equipo">
      {AGENT_ORDER.map((id) => (
        <li key={id}>
          <AgentAvatar agent={id} size={36} />
          <span className="small strong">{AGENTS[id].name}</span>
          <span className="muted small">{AGENTS[id].does}</span>
        </li>
      ))}
    </ul>
  );
}

function Bubble({ line }: { line: Line }) {
  if (line.from === "tu")
    return (
      <div className="say me">
        <div className="bubble out">
          <p>{line.text}</p>
        </div>
      </div>
    );
  return (
    <div className="say">
      <AgentAvatar agent={line.from} size={30} />
      <div className={`bubble in${line.card ? " wide" : ""}`}>
        <p className="bubble-from strong small">{AGENTS[line.from].name}</p>
        <p>{line.text}</p>
        {line.card === "team" && <TeamCard />}
      </div>
    </div>
  );
}

function Summary({ draft }: { draft: SignupDraft }) {
  return (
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
  );
}

export function OnboardingChat() {
  usePageTitle("Crear tu cuenta");
  const api = useApi();
  const { finishSignup, logout } = useAuth();
  const [mode, setMode] = useState<"chat" | "form">("chat");
  const [step, setStep] = useState<ChatStep | "loading">("loading");
  const [form, setForm] = useState<SignupForm>(EMPTY_FORM);
  const [value, setValue] = useState("");
  const [draft, setDraft] = useState<SignupDraft | null>(null);
  const [fieldErr, setFieldErr] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    unwrap(api.GET("/signup/draft"))
      .then((result) => {
        if (result.draft) {
          setDraft(result.draft);
          setForm(formFromDraft(result.draft));
          setStep("summary");
        } else setStep("name");
      })
      .catch((cause) => {
        setError(errorMessage(cause));
        setStep("name");
      });
  }, [api]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: baja con cada paso.
  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: "end" });
  }, [step]);

  function goTo(next: ChatStep, current: SignupForm) {
    setStep(next);
    setFieldErr(null);
    setValue(next === "summary" ? "" : current[next]);
  }

  async function saveDraft(current: SignupForm) {
    setBusy(true);
    setError(null);
    try {
      const result = await unwrap(
        api.PUT("/signup/draft", { body: draftBody(current) }),
      );
      setDraft(result.draft);
      goTo("summary", current);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  function answer(field: FieldStep, raw: string) {
    const problem = fieldError(field, raw, form);
    if (problem) {
      setFieldErr(problem);
      return;
    }
    const current = { ...form, [field]: raw.trim() };
    setForm(current);
    const next = nextStep(field);
    if (next === "summary") void saveDraft(current);
    else goTo(next, current);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (step === "loading" || step === "summary" || busy) return;
    answer(step, value);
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

  if (mode === "form") return <Signup />;

  const lines = step === "loading" ? [] : transcript(step, form);
  const spec =
    step !== "loading" && step !== "summary" ? STEP_SPECS[step] : null;

  return (
    <div className="onboard-screen">
      <header className="onboard-top">
        <span className="onboard-brand">
          <BrandMark size={30} />
          <span className="brand">En Corto</span>
        </span>
        <span className="row">
          <button
            className="btn ghost small"
            type="button"
            onClick={() => setMode("form")}
          >
            Prefiero un formulario
          </button>
          <button
            className="btn ghost small"
            type="button"
            onClick={() => void logout()}
          >
            Salir
          </button>
        </span>
      </header>
      <main className="onboard" id="contenido">
        <h1 className="sr-only">Crea tu cuenta con tu equipo</h1>
        {step === "loading" ? (
          <Loading label="Cargando tu alta" />
        ) : (
          <div
            className="onboard-log"
            role="log"
            aria-label="Alta con tu equipo"
          >
            {lines.map((l) => (
              <Bubble key={l.key} line={l} />
            ))}
            {step === "summary" && draft && (
              <div className="say">
                <AgentAvatar agent="encorto" size={30} />
                <div className="bubble in wide">
                  <Summary draft={draft} />
                  {error && (
                    <p className="error" role="alert">
                      {error}
                    </p>
                  )}
                  <div className="row wrap">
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
                      onClick={() => goTo("name", form)}
                      disabled={busy}
                    >
                      Corregir
                    </button>
                  </div>
                </div>
              </div>
            )}
            <div ref={endRef} className="chat-end" />
          </div>
        )}
        {spec && step !== "loading" && step !== "summary" && (
          <form className="onboard-input" onSubmit={submit} noValidate>
            <label className="sr-only" htmlFor={`alta-${step}`}>
              {spec.label}
            </label>
            <div className="composer">
              <input
                key={step}
                id={`alta-${step}`}
                // biome-ignore lint/a11y/noAutofocus: la plática sigue en la respuesta.
                autoFocus
                value={value}
                onChange={(e) => {
                  setValue(e.target.value);
                  setFieldErr(null);
                }}
                placeholder={spec.placeholder}
                inputMode={spec.inputMode}
                autoComplete={spec.autoComplete}
                maxLength={spec.maxLength}
                aria-invalid={fieldErr ? true : undefined}
                aria-describedby={fieldErr ? "alta-error" : undefined}
              />
              <button
                className="btn primary send"
                type="submit"
                aria-label="Enviar"
                disabled={busy}
              >
                <Icon name="enviar" size={20} />
              </button>
            </div>
            {fieldErr && (
              <p id="alta-error" className="error" role="alert">
                {fieldErr}
              </p>
            )}
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <div className="row wrap">
              {spec.skipLabel && (
                <button
                  className="chip"
                  type="button"
                  disabled={busy}
                  onClick={() => answer(step, "")}
                >
                  {spec.skipLabel}
                </button>
              )}
              {busy && <span className="muted small">Guardando…</span>}
            </div>
          </form>
        )}
        <p className="hint onboard-foot">
          Nada se activa hasta que confirmes. Tu CLABE se revisa aquí y otra vez
          en el banco.
        </p>
      </main>
    </div>
  );
}
