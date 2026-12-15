// Entrar: el mismo look de marca que la app móvil (casi negro, lima, la nube
// de En Corto) y un solo camino, Google. En el simulador hay atajos de demo.
import { useEffect, useId, useRef, useState } from "react";
import { useRuntime } from "../app/context";
import { usePageTitle } from "../app/usePageTitle";
import { AgentAvatar } from "../components/AgentAvatar";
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
      <button
        className="btn ghost login-correo-link"
        type="button"
        aria-expanded="false"
        onClick={() => setOpen(true)}
      >
        Entrar con correo
      </button>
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
        <p className="login-error" role="alert">
          {error}
        </p>
      )}
      <button className="btn" type="submit" disabled={busy}>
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
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onGoogle() {
    if (mock) {
      // Simulador: sin red, entra directo a la cuenta de demo.
      await signInWithGoogleCode(MOCK_GOOGLE_OPERATOR);
      return;
    }
    setBusy(true);
    setStatus(null);
    const message = await startGoogleLogin();
    setStatus(message ?? "Te llevamos a Google…");
    // Si navega, la página se va; si falló, se vuelve a poder intentar.
    setBusy(message === null);
  }

  return (
    <main className="login">
      <div className="login-inner">
        <div className="login-copy">
          <p className="login-brand">
            <AgentAvatar agent="encorto" size={72} />
            <span className="brand">En Corto</span>
          </p>
          <h1>Cobra tus consultas con CoDi.</h1>
          <p className="login-lead">
            Tú apruebas cada cobro. El banco confirma cada pago.
          </p>
          {notice && (
            <p className="login-notice" role="status">
              {notice}
            </p>
          )}
          {status && (
            <p className="login-notice" role="status">
              {status}
            </p>
          )}
          <button
            className="btn primary login-google"
            type="button"
            disabled={busy}
            onClick={() => void onGoogle()}
          >
            <GoogleMark />
            Entrar con Google
          </button>
          {passwordOffered && <PasswordLogin />}
          <p className="login-small">Tus pacientes solo usan WhatsApp.</p>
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
        <div className="login-art" aria-hidden="true">
          <AgentAvatar agent="encorto" size={260} />
        </div>
      </div>
    </main>
  );
}
