// Avisos de pacientes (`patient.alert`): el evento trae solo ids y el tipo; el
// texto humano se arma aquí con el cobro que se consulta aparte.
import type { AppEvent, Charge } from "../api/types";
import { formatTime } from "./format";

type AlertData = Extract<AppEvent["data"], { kind: unknown }>;
export type AlertKind = AlertData["kind"];

export const ALERT_KINDS: readonly AlertKind[] = [
  "payment_sent",
  "payment_failed",
  "payment_unknown",
  "patient_message",
  "move_requested",
  "move_released",
  "attendance_confirmed",
  "patient_unreachable",
  "payment_unanswered",
  "appointment_unconfirmed",
];

/** Los clientes deben ignorar los tipos que no conocen (contrato). */
export function isAlertKind(value: unknown): value is AlertKind {
  return (
    typeof value === "string" &&
    (ALERT_KINDS as readonly string[]).includes(value)
  );
}

export interface PatientAlert {
  /** id del evento SSE (único en la sesión). */
  key: string;
  at: string;
  chargeId: string;
  kind: AlertKind;
  planId?: string;
  /** Solo `appointment_unconfirmed`: quién es y la hora de su cita. */
  alias?: string;
  appointmentAt?: string;
  read: boolean;
}

export interface AlertView {
  title: string;
  detail: string;
  tone: "ok" | "warn" | "info";
  /** A dónde lleva: el plan por aprobar o el cobro. */
  to: string;
  toLabel: string;
  /** Hay que contestarle al paciente: ofrece «Escribirle». */
  canWrite: boolean;
  /** Atajos que dejan un borrador en el chat (nunca se manda solo). */
  quick?: { label: string; text: string }[];
}

/** Las frases que el servidor entiende tal cual ante un `appointment_unconfirmed` (D30). */
export const UNCONFIRMED_QUICK = [
  { label: "Recuérdale", text: "recuérdale" },
  { label: "Liberar el espacio", text: "libera el espacio" },
  { label: "Dejarla así", text: "déjala así" },
] as const;

/** `/chat?texto=…`: abre el chat con el borrador escrito. */
export const chatDraftPath = (text: string) =>
  `/chat?texto=${encodeURIComponent(text)}`;

type Known = Pick<Charge, "patient" | "amountMinor" | "appointmentAt">;

/** `amount` y `when` ya vienen formateados (así este módulo no depende de la hora). */
export function describeAlert(
  alert: Pick<
    PatientAlert,
    "kind" | "chargeId" | "planId" | "alias" | "appointmentAt"
  >,
  charge: Known | undefined,
  fmt: { money: (minor: number) => string; when: (iso: string) => string },
  /** La palabra del giro («paciente», «alumno»…); sin giro, «cliente». */
  client = "cliente",
): AlertView {
  const who = charge?.patient.alias ?? `Un ${client}`;
  const cita = charge ? ` (cita del ${fmt.when(charge.appointmentAt)})` : "";
  const toCharge = {
    to: `/cobros/${alert.chargeId}`,
    toLabel: "Ver la cita",
  };
  switch (alert.kind) {
    case "payment_sent":
      return {
        title: "Cobro enviado",
        detail: `${who} eligió cómo pagar y ya le mandamos el cobro CoDi${charge ? ` de ${fmt.money(charge.amountMinor)}` : ""}${cita}. Cuenta como pagado cuando el banco lo confirme.`,
        tone: "info",
        canWrite: false,
        ...toCharge,
      };
    case "payment_failed":
      return {
        title: "No se pudo mandar el cobro",
        detail: `No se le cobró nada a ${who}${cita}. Revisa la cita.`,
        tone: "warn",
        canWrite: true,
        ...toCharge,
      };
    case "payment_unknown":
      return {
        title: "No sabemos si llegó el cobro",
        detail: `No sabemos si el cobro de ${who} llegó al banco${cita}. No lo repitas hasta revisarlo.`,
        tone: "warn",
        canWrite: false,
        ...toCharge,
      };
    case "patient_message":
      return {
        title: `${who} te escribió`,
        detail: "Mandó algo que tu equipo no atiende. Contéstale tú.",
        tone: "warn",
        canWrite: true,
        ...toCharge,
      };
    case "move_requested":
      return alert.planId
        ? {
            title: `${who} quiere cambiar su cita`,
            detail: `Pidió otro horario${cita}. Apruébalo o recházalo en Por aprobar.`,
            tone: "warn",
            to: "/planes",
            toLabel: "Ver el plan",
            canWrite: true,
          }
        : {
            title: `${who} quiere cambiar su cita`,
            detail: `Pidió otro horario${cita}, pero no quedó un plan por aprobar. Escríbele para acordarlo.`,
            tone: "warn",
            canWrite: true,
            ...toCharge,
          };
    case "move_released":
      return {
        title: "El cambio de cita no se hizo",
        detail: `La cita de ${who} sigue igual${cita}. Ya se le avisó.`,
        tone: "info",
        canWrite: false,
        ...toCharge,
      };
    case "attendance_confirmed":
      return {
        title: `${who} confirmó que viene`,
        detail: `Confirmó su asistencia${cita}.`,
        tone: "ok",
        canWrite: false,
        ...toCharge,
      };
    case "patient_unreachable":
      // Mismo texto que la app móvil (lib/alerts.ts); D20/D28 en el backend.
      return {
        title: charge ? `No pude escribirle a ${who}` : "No pude escribirle",
        detail: `El mensaje no le llegó${cita}. Revisa su WhatsApp y, si hace falta, escríbele tú.`,
        tone: "warn",
        canWrite: true,
        ...toCharge,
      };
    case "payment_unanswered":
      // Push del backend (D29): «Cobro sin pagar».
      return {
        title: "Cobro sin pagar",
        detail: `El cobro CoDi de ${who} venció sin pagarse${cita}. Decide si recordarle, cancelarlo o dejarlo así.`,
        tone: "warn",
        canWrite: true,
        ...toCharge,
      };
    case "appointment_unconfirmed": {
      // Mismo texto que la app móvil (lib/alerts.ts); D30 en el backend.
      const name =
        alert.alias?.trim() || charge?.patient.alias || `Tu ${client}`;
      const at = alert.appointmentAt ?? charge?.appointmentAt;
      const hour = at && !Number.isNaN(Date.parse(at)) ? formatTime(at) : null;
      return {
        title: "Cita sin confirmar",
        detail: `${name} no ha confirmado ${hour ? `su cita de las ${hour}` : "su cita"}.`,
        tone: "warn",
        canWrite: false,
        quick: [...UNCONFIRMED_QUICK],
        ...toCharge,
      };
    }
  }
}
