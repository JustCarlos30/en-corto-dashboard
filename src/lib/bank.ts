// El estado de la CLABE en una sola frase, igual en la bienvenida, Conectores
// y Ajustes (y en la app móvil). Mientras no esté activa en Banxico (hasta 5
// días hábiles), los cobros CoDi entran a la cuenta de En Corto.
import type { BankStatus } from "../api/types";

export const BANK_PENDING_LINE =
  "Banxico la activa en hasta 5 días hábiles. Mientras, tus cobros entran a la cuenta de En Corto.";

const REJECTED_LINE =
  "El banco rechazó la cuenta. Revisa la CLABE y el titular.";

export interface BankView {
  label: "Activándose" | "Activa" | "Rechazada";
  tone: "warn" | "ok-soft" | "bad";
  /** La segunda línea; null cuando ya está activa. */
  detail: string | null;
}

export function bankView(
  status: BankStatus,
  /** La frase del servidor: solo se usa para explicar un rechazo. */
  message?: string,
): BankView {
  if (status === "activa")
    return { label: "Activa", tone: "ok-soft", detail: null };
  if (status === "rechazada")
    return {
      label: "Rechazada",
      tone: "bad",
      detail: message?.trim() || REJECTED_LINE,
    };
  return { label: "Activándose", tone: "warn", detail: BANK_PENDING_LINE };
}
