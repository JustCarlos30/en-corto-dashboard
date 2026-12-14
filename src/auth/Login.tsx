import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { errorMessage } from "../api/client";
import { useRuntime } from "../app/context";
import { formatPhone } from "../lib/format";
import { normPhone } from "../lib/patients";
import { useAuth } from "./AuthProvider";

export function Login({ notice }: { notice?: string }) {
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
            {cookieCapable ? (
              <>
                {/* Modo cookie: la cookie del panel sale de /vincular + Google
                    (el enlace llega por WhatsApp). El código por WhatsApp
                    (bearer) queda como alternativa. */}
                <h1>Entra a tu panel</h1>
                <p className="muted">
                  Escribe «Vincular Google» en WhatsApp y abre el enlace que te
                  mandamos. Con tu cuenta ya vinculada, entra con Google.
                </p>
                {notice && <p className="notice">{notice}</p>}
                <a className="btn primary block" href="/vincular">
                  Entrar con Google
                </a>
                <p className="or">o con tu número</p>
                <p className="muted">Te mandamos un código por WhatsApp.</p>
              </>
            ) : (
              <>
                <h1>Entra con tu número</h1>
                <p className="muted">
                  Tu número es tu cuenta. Te mandamos un código por WhatsApp.
                </p>
                {notice && <p className="notice">{notice}</p>}
              </>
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
              {busy ? "Enviando…" : "Mandar código"}
            </button>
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
