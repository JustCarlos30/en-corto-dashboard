// Entrar: el mismo look de marca que la app móvil (casi negro, lima, la nube
// de En Corto) y un solo camino, Google. En el simulador hay atajos de demo.
import { useEffect, useId, useRef, useState } from "react";
import { useRuntime } from "../app/context";
import { usePageTitle } from "../app/usePageTitle";
import { AgentAvatar } from "../components/AgentAvatar";
import type { AgentId } from "../lib/agents";
import { useAuth } from "./AuthProvider";
import { startGoogleLogin } from "./google";
import { googleCodeFor, MOCK_GOOGLE_OPERATOR } from "./mockGoogle";
import { PASSWORD_OTHER, passwordLoginOffered } from "./password";

let mockNewAccounts = 0;

/** La «G» sobre círculo blanco, dibujada aquí (sin imágenes externas). */
function GoogleMark() {
  return (
    <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true">
      <circle cx="13" cy="13" r="13" fill="#ffffff" />
      <text
        x="13"
        y="18.5"
        textAnchor="middle"
        fontSize="16"
        fontWeight="800"
        fontFamily="Arial, sans-serif"
        fill="#4285f4"
      >
        G
      </text>
    </svg>
  );
}

/** Señal discreta para un aviso: un círculo con «!», trazado aquí. */
function AlertMark() {
  return (
    <svg
      className="login-alert-mark"
      width="18"
      height="18"
      viewBox="0 0 18 18"
      aria-hidden="true"
    >
      <circle
        cx="9"
        cy="9"
        r="8"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
      />
      <path
        d="M9 5v5"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <circle cx="9" cy="12.8" r="1.1" fill="currentColor" />
    </svg>
  );
}

/** Lo que garantiza En Corto, con el rol del equipo que lo cuida (copy del producto). */
const PROOF: Array<{ agent: AgentId; title: string; text: string }> = [
  {
    agent: "encorto",
    title: "Tu equipo arma cada cobro",
    text: "Y te lo deja para aprobar. Nada sale sin tu «sí».",
  },
  {
    agent: "recordatorio",
    title: "Tus clientes solo usan WhatsApp.",
    text: "Reciben su cita ahí y pagan con CoDi desde la app de su banco.",
  },
  {
    agent: "banco",
    title: "«¡Ya cayó!» solo cuando el banco confirma",
    text: "El dinero va directo a tu cuenta.",
  },
];

/** Cuenta de demo para los jueces del hackatón (vinculada a la cuenta de la operadora). */
const JUDGE_EMAIL = "jueceshackathon@aiengineer.com";
const JUDGE_PASSWORD = "peyHackAthon";

function JudgeHint() {
  return (
    <p className="login-small login-jueces">
      *Si eres juez, entra con correo para usar una cuenta vinculada:{" "}
      {JUDGE_EMAIL} · contraseña {JUDGE_PASSWORD}
    </p>
  );
}

/** Entrar con correo: enlace discreto que abre un formulario pequeño. */
function PasswordLogin() {
  const { signInWithPassword } = useAuth();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const id = useId();

  useEffect(() => {
    if (open) emailRef.current?.focus();
  }, [open]);

  if (!open)
    return (
      <>
        <button
          className="btn ghost login-correo-link"
          type="button"
          aria-expanded="false"
          onClick={() => {
            setEmail(JUDGE_EMAIL);
            setPassword(JUDGE_PASSWORD);
            setOpen(true);
          }}
        >
          Entrar con correo
        </button>
        <JudgeHint />
      </>
    );

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    let message: string | null;
    try {
      message = await signInWithPassword(email.trim(), password);
    } catch {
      message = PASSWORD_OTHER;
    }
    if (message !== null) {
      setError(message);
      setBusy(false);
      return;
    }
    // Entró: la contraseña no se queda en memoria de la pantalla.
    setPassword("");
  }

  return (
    <form className="login-correo" onSubmit={(e) => void onSubmit(e)}>
      <JudgeHint />
      <div className="field">
        <label htmlFor={`${id}-email`}>Correo</label>
        <input
          id={`${id}-email`}
          ref={emailRef}
          type="email"
          autoComplete="username"
          required
          value={email}
          aria-invalid={error ? true : undefined}
          onChange={(e) => setEmail(e.target.value)}
        />
      </div>
      <div className="field">
        <label htmlFor={`${id}-pass`}>Contraseña</label>
        <div className="login-pass">
          <input
            id={`${id}-pass`}
            type={show ? "text" : "password"}
            autoComplete="current-password"
            required
            value={password}
            aria-invalid={error ? true : undefined}
            onChange={(e) => setPassword(e.target.value)}
          />
          <button
            className="btn ghost"
            type="button"
            aria-pressed={show}
            onClick={() => setShow((v) => !v)}
          >
            {show ? "Ocultar" : "Mostrar"}
          </button>
        </div>
      </div>
      {error && (
        <p className="login-alert" role="alert">
          <AlertMark />
          <span>{error}</span>
        </p>
      )}
      <button
        className="btn login-submit"
        type="submit"
        disabled={busy}
        aria-busy={busy}
      >
        {busy && <span className="spinner" aria-hidden="true" />}
        {busy ? "Entrando…" : "Entrar"}
      </button>
    </form>
  );
}

export function Login({ notice }: { notice?: string }) {
  usePageTitle("Entrar");
  const { signInWithGoogleCode } = useAuth();
  const { mock, api } = useRuntime();
  const [passwordOffered, setPasswordOffered] = useState(false);

  useEffect(() => {
    let alive = true;
    void passwordLoginOffered(api).then((ok) => {
      if (alive) setPasswordOffered(ok);
    });
    return () => {
      alive = false;
    };
  }, [api]);
  // Lo que falló al intentar; el aviso que llega de fuera se va al reintentar.
  const [failure, setFailure] = useState<string | null>(null);
  const [noticeShown, setNoticeShown] = useState(true);
  const [busy, setBusy] = useState(false);

  async function onGoogle() {
    if (busy) return;
    setBusy(true);
    setFailure(null);
    setNoticeShown(false);
    if (mock) {
      // Simulador: sin red, entra directo a la cuenta de demo.
      try {
        await signInWithGoogleCode(MOCK_GOOGLE_OPERATOR);
      } finally {
        setBusy(false);
      }
      return;
    }
    const message = await startGoogleLogin();
    // null: el navegador ya va a Google y el botón sigue ocupado hasta irse.
    if (message !== null) {
      setFailure(message);
      setBusy(false);
    }
  }

  const message = failure ?? (noticeShown ? notice : undefined);
  const busyLabel = mock ? "Entrando…" : "Abriendo Google…";

  return (
    <main className="login">
      <div className="login-inner">
        <div className="login-copy">
          <p className="login-brand">
            <AgentAvatar agent="encorto" size={56} />
            <span className="brand">En Corto</span>
          </p>
          <h1>Cobra tus citas con CoDi.</h1>
          <p className="login-lead">
            Tú apruebas cada cobro. El banco confirma cada pago.
          </p>
          <div className="login-actions">
            <button
              className={`btn primary login-google${busy ? " is-busy" : ""}`}
              type="button"
              aria-disabled={busy}
              aria-busy={busy}
              onClick={() => void onGoogle()}
            >
              <span className="login-g">
                <GoogleMark />
              </span>
              <span className="login-google-label">
                {busy ? busyLabel : "Entrar con Google"}
              </span>
            </button>
            <p className="sr-only" role="status">
              {busy ? busyLabel : ""}
            </p>
            {message && (
              <p
                className={`login-alert${failure ? " is-failure" : ""}`}
                role={failure ? "alert" : "status"}
              >
                <AlertMark />
                <span>{message}</span>
              </p>
            )}
            {passwordOffered && <PasswordLogin />}
          </div>
          {mock && (
            <div className="login-demo">
              <p className="login-small">
                Simulador: no salimos a Google. Entras a la cuenta de demo.
              </p>
              <button
                className="btn ghost"
                type="button"
                onClick={() =>
                  void signInWithGoogleCode(
                    googleCodeFor(`nueva-${++mockNewAccounts}`),
                  )
                }
              >
                Simulador: probar como cuenta nueva
              </button>
            </div>
          )}
        </div>
        <section className="login-team" aria-label="Cómo cobra En Corto">
          <div className="login-hero" aria-hidden="true">
            <span className="login-cloud">
              <AgentAvatar agent="encorto" size={168} />
            </span>
          </div>
          <ul className="login-proof">
            {PROOF.map((p) => (
              <li key={p.agent} className="login-proof-item">
                <AgentAvatar agent={p.agent} size={34} />
                <div>
                  <p className="login-proof-title">{p.title}</p>
                  <p className="login-proof-text">{p.text}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </main>
  );
}
