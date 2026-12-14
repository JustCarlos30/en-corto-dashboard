// Preferencias de avisos push (DECISIONS D5). El dashboard no recibe push,
// pero es donde la operadora decide cuáles le llegan a la app móvil.
import type { NotificationPreferences, PushData } from "../api/types";

export type PushPrefKey = "paymentVerified" | "planCreated" | "chatMessage";

/** Cada tipo de `PushData` respeta su preferencia. */
export const PREF_FOR_PUSH: Record<PushData["type"], PushPrefKey> = {
  "payment.verified": "paymentVerified",
  "plan.created": "planCreated",
  "chat.message": "chatMessage",
};

/**
 * Las que se pueden cambiar. `chargeUpdated` está reservada en el contrato
 * (`charge.updated` no manda push), así que no se ofrece.
 */
export const PUSH_PREFS: ReadonlyArray<{
  key: PushPrefKey;
  type: PushData["type"];
  label: string;
  help: string;
}> = [
  {
    key: "paymentVerified",
    type: "payment.verified",
    label: "«¡Ya cayó!»",
    help: "pago confirmado por el banco",
  },
  {
    key: "planCreated",
    type: "plan.created",
    label: "Plan por aprobar",
    help: "el asistente preparó algo",
  },
  {
    key: "chatMessage",
    type: "chat.message",
    label: "Respuesta del asistente",
    help: "mensaje nuevo en el chat",
  },
];

/** Omisiones del contrato (`default` de NotificationPreferences). */
export const PREF_DEFAULTS: Required<NotificationPreferences> = {
  paymentVerified: true,
  planCreated: true,
  chatMessage: true,
  chargeUpdated: false,
};

export function withPrefDefaults(
  prefs: NotificationPreferences | undefined | null,
): Required<NotificationPreferences> {
  return { ...PREF_DEFAULTS, ...prefs };
}
