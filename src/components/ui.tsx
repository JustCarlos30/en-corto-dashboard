import type { ReactNode } from "react";
import { errorMessage } from "../api/client";
import type { PaymentStatus } from "../api/types";

export function Loading({ label = "Cargando" }: { label?: string }) {
  return (
    <div className="state" role="status" aria-live="polite">
      <span className="spinner" aria-hidden="true" />
      <span>{label}…</span>
    </div>
  );
}

export function ErrorState({
  error,
  onRetry,
}: {
  error: unknown;
  onRetry?: () => void;
}) {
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

const STATUS: Record<PaymentStatus, { label: string; tone: string }> = {
  draft: { label: "Borrador", tone: "muted" },
  offered: { label: "Enviado", tone: "info" },
  sending: { label: "Enviando", tone: "info" },
  pending: { label: "Pendiente", tone: "warn" },
  // «¡Ya cayó!» solo cuando la API dice verified (banco + conciliación).
  verified: { label: "¡Ya cayó!", tone: "ok" },
  expired: { label: "Vencido", tone: "muted" },
  rejected: { label: "Rechazado", tone: "bad" },
  unknown: { label: "Por confirmar", tone: "warn" },
  cancelled: { label: "Cancelado", tone: "muted" },
};

export const STATUS_OPTIONS = Object.entries(STATUS).map(
  ([value, { label }]) => ({
    value: value as PaymentStatus,
    label: value === "verified" ? "Pagado (banco)" : label,
  }),
);

export function StatusBadge({ status }: { status: PaymentStatus }) {
  const { label, tone } = STATUS[status];
  return <span className={`badge ${tone}`}>{label}</span>;
}

export function canCancel(status: PaymentStatus): boolean {
  return ["draft", "offered", "sending", "pending", "unknown"].includes(status);
}
