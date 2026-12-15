import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { errorMessage } from "../api/client";
import { useRuntime } from "../app/context";
import { usePageTitle } from "../app/usePageTitle";
import { formatPhone } from "../lib/format";
import { normPhone } from "../lib/patients";
import { useAuth } from "./AuthProvider";
import { outcomeMessage, startGoogleLogin, takeLoginOutcome } from "./google";

export function Login({ notice }: { notice?: string }) {
  usePageTitle("Entrar");
  const { requestOtp, verifyOtp } = useAuth();
  const { mock, cookieCapable } = useRuntime();
  const [step, setStep] = useState<"phone" | "code">("phone");
  const [phoneInput, setPhoneInput] = useState("");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [testCode, setTestCode] = useState<string | undefined>();
  const [wait, setWait] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [googleStatus, setGoogleStatus] = useState<string | null>(null);
  const [googleBusy, setGoogleBusy] = useState(false);
  const codeRef = useRef<HTMLInputElement>(null);
  const errorId = useId();

  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => setWait((n) => n - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  useEffect(() => {
    if (step === "code") codeRef.current?.focus();
  }, [step]);

  // Al volver de Google (/app/#login=…): mostrar el resultado y limpiar el hash.
  useEffect(() => {
    const message = takeLoginOutcome();
    if (message) setGoogleStatus(message);
  }, []);

  async function onGoogle() {
    if (mock) {
      // Simulador: sin red; muestra lo que diría el regreso de una cuenta sin vincular.
      setGoogleStatus(
        `Simulador: no salimos a Google. ${outcomeMessage("sin-vincular")}`,
      );
      return;
    }
    setGoogleBusy(true);
    setGoogleStatus(null);
    const message = await startGoogleLogin();
    setGoogleStatus(message ?? "Te llevamos a Google…");
    setGoogleBusy(false);
  }

  async function send(target: string) {
    setBusy(true);
    setError(null);
    try {
      const result = await requestOtp(target);
      setPhone(target);
      setTestCode(result.testCode);
      setWait(result.resendAfterSeconds);
      setStep("code");
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function onPhone(event: FormEvent) {
    event.preventDefault();
    const normalized = normPhone(phoneInput);
    if (!normalized) {
      setError("Escribe tu número de 10 dígitos.");
      return;
    }
    await send(normalized);
  }

  async function onCode(event: FormEvent) {
    event.preventDefault();
    if (!/^\d{6}$/.test(code)) {
      setError("El código tiene 6 dígitos.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await verifyOtp(phone, code);
    } catch (cause) {
      setError(errorMessage(cause));
      setBusy(false);
    }
  }

  return (
    <main className="auth">
      <div className="auth-card">
        <p className="brand">En Corto</p>
        {step === "phone" ? (
          <form onSubmit={onPhone} noValidate>
            <h1>Entra con tu número</h1>
            <p className="muted">
              Tu número es tu cuenta. Te mandamos un código por WhatsApp; sirve
              una sola vez.
            </p>
            {notice && <p className="notice">{notice}</p>}
            {googleStatus && (
              <p className="notice" role="status">
                {googleStatus}
              </p>
            )}
            <label className="field">
              <span>Teléfono (10 dígitos)</span>
              <input
                inputMode="tel"
                autoComplete="tel-national"
                value={phoneInput}
                onChange={(e) => setPhoneInput(e.target.value)}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? errorId : undefined}
                placeholder="55 1234 5678"
              />
            </label>
            {mock && (
              <p className="hint">
                Simulador: usa 55 1234 5678 para la cuenta de demo; otro número
                abre el alta.
              </p>
            )}
            {error && (
              <p id={errorId} className="error" role="alert">
                {error}
              </p>
            )}
            <button className="btn primary block" type="submit" disabled={busy}>
              {busy ? "Enviando…" : "Mandarme el código"}
            </button>
            {(cookieCapable || mock) && (
              <>
                {/* Solo para quien ya vinculó su cuenta de Google: la sesión del
                    panel sale de POST /login/start (ADR 0020). No es la forma
                    de empezar: el código funciona sin vincular nada. */}
                <p className="or">o, si ya la vinculaste</p>
                <button
                  className="btn block"
                  type="button"
                  disabled={googleBusy}
                  onClick={() => void onGoogle()}
                >
                  {googleBusy ? "Abriendo Google…" : "Entrar con Google"}
                </button>
                <p className="hint">
                  Solo funciona con una cuenta de Google que ya vinculaste
                  antes. Si no, usa tu número y tu código.
                </p>
              </>
            )}
          </form>
        ) : (
          <form onSubmit={onCode} noValidate>
            <h1>Escribe el código</h1>
            <p className="muted">
              Lo mandamos por WhatsApp al {formatPhone(phone)}.
            </p>
            {testCode && (
              <p className="notice">Modo de prueba: tu código es {testCode}.</p>
            )}
            <label className="field">
              <span>Código de 6 dígitos</span>
              <input
                ref={codeRef}
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? errorId : undefined}
              />
            </label>
            {error && (
              <p id={errorId} className="error" role="alert">
                {error}
              </p>
            )}
            <button className="btn primary block" type="submit" disabled={busy}>
              {busy ? "Entrando…" : "Entrar"}
            </button>
            <div className="row between">
              <button
                className="btn ghost"
                type="button"
                onClick={() => setStep("phone")}
              >
                Cambiar número
              </button>
              <button
                className="btn ghost"
                type="button"
                disabled={wait > 0 || busy}
                onClick={() => send(phone)}
              >
                {wait > 0 ? `Reenviar en ${wait} s` : "Reenviar código"}
              </button>
            </div>
          </form>
        )}
      </div>
    </main>
  );
}
