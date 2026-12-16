// Aviso de citas sin confirmar (D30): cuántas horas antes de la cita el equipo
// le avisa si el paciente no ha confirmado. 0 = apagado. El servidor decide.
import type { Me } from "../api/types";

export type UnconfirmedHours = 0 | 1 | 2 | 3;

export const UNCONFIRMED_OPTIONS: readonly {
  value: UnconfirmedHours;
  label: string;
}[] = [
  { value: 0, label: "Apagado" },
  { value: 1, label: "1 hora antes" },
  { value: 2, label: "2 horas antes" },
  { value: 3, label: "3 horas antes" },
];

/** Un servidor anterior no manda el campo: cuenta como apagado. */
export function unconfirmedHours(
  me: Partial<Pick<Me, "unconfirmedAlertHours">> | null | undefined,
): UnconfirmedHours {
  const h = me?.unconfirmedAlertHours;
  return h === 1 || h === 2 || h === 3 ? h : 0;
}

export function unconfirmedHelp(client = "paciente"): string {
  return `Si tu ${client} no confirma antes de ese tiempo, tu equipo te avisa para que decidas si le recuerdas o liberas el espacio.`;
}
