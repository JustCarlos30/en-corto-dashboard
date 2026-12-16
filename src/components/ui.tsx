import { type ReactNode, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { errorMessage, isUnavailable } from "../api/client";
import type { PaymentStatus } from "../api/types";
import { TEST_MODE_TEXT, TEST_MODE_TITLE } from "../lib/bank";

export function ErrorState({
  error,
  onRetry,
}: {
  error: unknown;
  onRetry?: () => void;
}) {
  if (isUnavailable(error))
    return (
      <div className="state calm-state" role="status">
        <p className="strong">No disponible por ahora</p>
        <p className="muted small">
          {errorMessage(error)}
          {error.retryAfter
            ? ` Prueba de nuevo en ${error.retryAfter >= 60 ? `${Math.round(error.retryAfter / 60)} min` : `${error.retryAfter} s`}.`
            : ""}
        </p>
        {onRetry && (
          <button className="btn" type="button" onClick={onRetry}>
            Reintentar
          </button>
        )}
      </div>
    );
  return (
    <div className="state error-state" role="alert">
      <p>{errorMessage(error)}</p>
      {onRetry && (
        <button className="btn" type="button" onClick={onRetry}>
          Reintentar
        </button>
      )}
    </div>
  );
}

export function Empty({
  title,
  children,
}: {
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="empty">
      <p className="empty-title">{title}</p>
      {children && <div className="empty-text">{children}</div>}
    </div>
  );
}

export function PageHeader({
  title,
  children,
}: {
  title: string;
  children?: ReactNode;
}) {
  return (
    <header className="page-hdr">
      <h1>{title}</h1>
      {children && <div className="page-actions">{children}</div>}
    </header>
  );
}

// Mismos nombres que la app móvil (lib/format.ts).
const STATUS: Record<PaymentStatus, { label: string; tone: string }> = {
  draft: { label: "Sin cobrar", tone: "muted" },
  offered: { label: "Ofrecido", tone: "info" },
  sending: { label: "Enviando", tone: "info" },
  pending: { label: "Esperando al banco", tone: "warn" },
  // «¡Ya cayó!» solo cuando la API dice verified (banco + conciliación).
  verified: { label: "¡Ya cayó!", tone: "ok" },
  expired: { label: "Vencido", tone: "muted" },
  rejected: { label: "Rechazado", tone: "bad" },
  unknown: { label: "Confirmando", tone: "warn" },
  cancelled: { label: "Cancelado", tone: "muted" },
};

export const STATUS_OPTIONS = Object.entries(STATUS).map(
  ([value, { label }]) => ({
    value: value as PaymentStatus,
    label: value === "verified" ? "Pagado (banco)" : label,
  }),
);

export function StatusBadge({
  status,
  attendanceOnly,
}: {
  status: PaymentStatus;
  /** Aprobado sin CLABE activa: al paciente solo se le pidió confirmar. */
  attendanceOnly?: boolean;
}) {
  const { label, tone } =
    attendanceOnly && status === "offered"
      ? { label: "Solo asistencia", tone: "muted" }
      : STATUS[status];
  return <span className={`badge ${tone}`}>{label}</span>;
}

/**
 * GET /me → `canCharge: false`: la CLABE aún no está activa y el servidor
 * exige CLABE propia. La única versión de esta frase (barra y Ajustes).
 */
export const CHARGE_BLOCKED_TEXT =
  "Tu CLABE aún no está activa en pey. Mientras tanto, a tus pacientes solo les pido confirmar su cita; no se cobra nada.";

/** Aviso fijo arriba de cada vista mientras no se pueda cobrar. */
export function ChargeBlockedNotice() {
  return (
    <p className="notice" role="status">
      <strong>Por ahora solo confirmo asistencia.</strong> {CHARGE_BLOCKED_TEXT}{" "}
      <Link to="/ajustes">Ver mi CLABE</Link>
    </p>
  );
}

/**
 * Modo prueba (se cobra a la cuenta de prueba mientras la CLABE no está
 * activa). Va arriba del chat; con `canCharge: false` toca el de arriba.
 */
export function TestModeNotice() {
  return (
    <p className="notice" role="status">
      <strong>{TEST_MODE_TITLE}.</strong> {TEST_MODE_TEXT}{" "}
      <Link to="/ajustes">Ver mi CLABE en Ajustes</Link>
    </p>
  );
}

/** Falta el pago: se le puede mandar un recordatorio. */
export function isUnpaid(status: PaymentStatus): boolean {
  return status === "offered" || status === "pending" || status === "unknown";
}

/**
 * Se puede cancelar un cobro sin pagar (D24): borrador, enviado, pendiente,
 * por confirmar, rechazado o vencido. Nunca pagado; `sending` espera al banco.
 */
export const CANCELLABLE: readonly PaymentStatus[] = [
  "draft",
  "offered",
  "pending",
  "unknown",
  "rejected",
  "expired",
];

export function canCancel(status: PaymentStatus): boolean {
  return CANCELLABLE.includes(status);
}

/** Ya había un cobro CoDi en el banco del paciente: no se puede retirar. */
export function codiAlreadySent(status: PaymentStatus): boolean {
  return status === "pending" || status === "unknown" || status === "expired";
}

/**
 * Acción destructiva con un paso de confirmación en el mismo lugar: el primer
 * clic pregunta, el foco pasa a «Sí» y «No» lo devuelve al botón de origen.
 */
export function ConfirmAction({
  label,
  prompt,
  confirmLabel,
  busyLabel,
  onConfirm,
  className = "btn ghost",
}: {
  label: string;
  prompt: string;
  confirmLabel: string;
  busyLabel: string;
  onConfirm: () => Promise<void> | void;
  className?: string;
}) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const yes = useRef<HTMLButtonElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const wasAsking = useRef(false);

  useEffect(() => {
    if (asking) yes.current?.focus();
    else if (wasAsking.current) trigger.current?.focus();
    wasAsking.current = asking;
  }, [asking]);

  async function confirm() {
    setBusy(true);
    try {
      await onConfirm();
    } finally {
      setBusy(false);
      setAsking(false);
    }
  }

  if (!asking)
    return (
      <button
        ref={trigger}
        className={className}
        type="button"
        onClick={() => setAsking(true)}
      >
        {label}
      </button>
    );
  return (
    <div className="confirm-inline" role="group" aria-label={prompt}>
      <span className="small">{prompt}</span>
      <button
        ref={yes}
        className="btn danger small"
        type="button"
        disabled={busy}
        aria-busy={busy}
        onClick={confirm}
      >
        {busy && <span className="spinner" aria-hidden="true" />}
        {busy ? busyLabel : confirmLabel}
      </button>
      <button
        className="btn ghost small"
        type="button"
        disabled={busy}
        onClick={() => setAsking(false)}
      >
        No
      </button>
    </div>
  );
}
