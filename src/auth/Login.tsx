import { useState } from "react";
import { useRuntime } from "../app/context";
import { usePageTitle } from "../app/usePageTitle";
import { useAuth } from "./AuthProvider";
import { startGoogleLogin } from "./google";
import { googleCodeFor, MOCK_GOOGLE_OPERATOR } from "./mockGoogle";

let mockNewAccounts = 0;

function GoogleMark() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="11" fill="#1b1d15" />
      <text
        x="12"
        y="17"
        textAnchor="middle"
        fontSize="15"
        fontWeight="700"
        fontFamily="Arial, sans-serif"
        fill="#f2f3ec"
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
    <main className="auth">
      <div className="auth-card">
        <p className="brand">En Corto</p>
        <h1>Entra a tu consultorio</h1>
        <p className="muted">Entras con tu cuenta de Google.</p>
        {notice && (
          <p className="notice" role="status">
            {notice}
          </p>
        )}
        {status && (
          <p className="notice" role="status">
            {status}
          </p>
        )}
        <button
          className="btn google block"
          type="button"
          disabled={busy}
          onClick={() => void onGoogle()}
        >
          <GoogleMark />
          Entrar con Google
        </button>
        {mock && (
          <>
            <p className="hint">
              Simulador: no salimos a Google. Entras a la cuenta de demo.
            </p>
            <button
              className="btn ghost block"
              type="button"
              onClick={() =>
                void signInWithGoogleCode(
                  googleCodeFor(`nueva-${++mockNewAccounts}`),
                )
              }
            >
              Simulador: probar como cuenta nueva
            </button>
          </>
        )}
      </div>
    </main>
  );
}
