// Entrar: el mismo look de marca que la app móvil (casi negro, lima, la nube
// de En Corto) y un solo camino, Google. En el simulador hay atajos de demo.
import { useState } from "react";
import { useRuntime } from "../app/context";
import { usePageTitle } from "../app/usePageTitle";
import { AgentAvatar } from "../components/AgentAvatar";
import { useAuth } from "./AuthProvider";
import { startGoogleLogin } from "./google";
import { googleCodeFor, MOCK_GOOGLE_OPERATOR } from "./mockGoogle";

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

export function Login({ notice }: { notice?: string }) {
  usePageTitle("Entrar");
  const { signInWithGoogleCode } = useAuth();
  const { mock } = useRuntime();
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
