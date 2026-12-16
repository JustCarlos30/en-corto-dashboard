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

/**
 * Modo prueba: con el ruteo al banco encendido, mientras la CLABE propia no
 * esté `activa` en pey los cobros CoDi se cobran a la cuenta de la plataforma.
 * La misma frase en el aviso del chat y en Ajustes.
 */
export const TEST_MODE_TITLE = "Estás en modo prueba";
export const TEST_MODE_TEXT =
  "Mientras validamos tu CLABE, tus cobros CoDi llegan a una cuenta de prueba de En Corto para que pruebes el cobro por QR y por notificación. Usa montos chicos. Cuando tu CLABE quede activa, cada pago llega directo a tu cuenta.";

/**
 * Qué aviso de cobro toca, nunca los dos:
 * - `blocked`: `canCharge: false`, el servidor exige CLABE propia (solo se
 *   confirma asistencia; el aviso de siempre).
 * - `test`: se cobra, pero a la cuenta de prueba mientras la CLABE no está activa.
 * - `null`: CLABE activa, o cuenta de la plataforma sin banco propio.
 */
export type ChargeMode = "blocked" | "test" | null;

export function chargeMode(
  me:
    | {
        canCharge?: boolean;
        bank?: { status: BankStatus } | null;
      }
    | null
    | undefined,
): ChargeMode {
  if (!me) return null;
  if (me.canCharge === false) return "blocked";
  if (!me.bank || me.bank.status === "activa") return null;
  return "test";
}
