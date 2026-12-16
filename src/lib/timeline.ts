// El registro de una cita en un solo lugar: qué ha pasado con su cobro, en
// orden, y quién lo firma. Sale solo de lo que el cobro ya trae; un paso que
// todavía no ocurre aparece al final como pendiente, sin hora.
import type { Charge } from "../api/types";
import type { AgentId } from "./agents";

export interface TimelineItem {
  key: string;
  /** Quién lo hizo; sin rol, lo hizo ella. */
  agent?: AgentId;
  label: string;
  /** Cuándo pasó; sin hora, todavía no pasa. */
  at?: string;
  state: "done" | "next" | "off";
}

export function chargeTimeline(
  c: Pick<
    Charge,
    | "status"
    | "attendance"
    | "attendanceOnly"
    | "createdAt"
    | "approvedAt"
    | "verifiedAt"
    | "appointmentAt"
  >,
  now: number = Date.now(),
): TimelineItem[] {
  const items: TimelineItem[] = [
    {
      key: "proposed",
      agent: "encorto",
      label: "Tu equipo lo propuso",
      at: c.createdAt,
      state: "done",
    },
  ];
  if (c.approvedAt)
    items.push({
      key: "approved",
      label: c.attendanceOnly
        ? "Lo aprobaste; se le pidió confirmar su cita"
        : "Lo aprobaste; se le mandó su cobro",
      at: c.approvedAt,
      state: "done",
    });
  if (c.status === "cancelled") {
    items.push({ key: "cancelled", label: "Se canceló", state: "off" });
    return items;
  }
  if (c.status === "verified" && c.verifiedAt)
    items.push({
      key: "paid",
      agent: "banco",
      label: "Pagó; lo confirmó el banco",
      at: c.verifiedAt,
      state: "done",
    });
  else if (c.status === "expired")
    items.push({ key: "expired", label: "Venció sin pagarse", state: "off" });
  else if (!c.attendanceOnly)
    items.push({
      key: "paid",
      agent: "banco",
      label: "Falta que el banco confirme el pago",
      state: "next",
    });
  const past = Date.parse(c.appointmentAt) <= now;
  if (c.attendance === "attended")
    items.push({
      key: "visit",
      agent: "agenda",
      label: "Vino a su cita",
      at: c.appointmentAt,
      state: "done",
    });
  else if (c.attendance === "missed")
    items.push({
      key: "visit",
      agent: "agenda",
      label: "No vino a su cita",
      at: c.appointmentAt,
      state: "off",
    });
  else if (c.attendance !== "cancelled")
    items.push({
      key: "visit",
      agent: "agenda",
      label: past ? "La cita ya pasó" : "Su cita",
      at: c.appointmentAt,
      state: past ? "done" : "next",
    });
  return items;
}
