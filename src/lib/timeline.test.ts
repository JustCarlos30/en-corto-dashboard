import { describe, expect, it } from "vitest";
import { chargeTimeline } from "./timeline";

const NOW = Date.parse("2026-12-16T18:00:00Z");
const base = {
  status: "offered" as const,
  attendance: "scheduled" as const,
  createdAt: "2026-12-16T14:31:00Z",
  appointmentAt: "2026-12-17T16:00:00Z",
};
const keys = (items: ReturnType<typeof chargeTimeline>) =>
  items.map((i) => `${i.key}:${i.state}`);

describe("registro de una cita", () => {
  it("propuesto y sin aprobar: falta el pago y la cita", () => {
    expect(keys(chargeTimeline(base, NOW))).toEqual([
      "proposed:done",
      "paid:next",
      "visit:next",
    ]);
  });

  it("pagado: lo firma El Banco con su hora", () => {
    const items = chargeTimeline(
      {
        ...base,
        status: "verified",
        approvedAt: "2026-12-16T14:32:00Z",
        verifiedAt: "2026-12-16T14:40:00Z",
      },
      NOW,
    );
    expect(keys(items)).toEqual([
      "proposed:done",
      "approved:done",
      "paid:done",
      "visit:next",
    ]);
    expect(items[2]).toMatchObject({
      agent: "banco",
      at: "2026-12-16T14:40:00Z",
    });
    // Aprobar lo hace ella: sin rol del equipo.
    expect(items[1]?.agent).toBeUndefined();
  });

  it("solo asistencia: no se espera pago", () => {
    expect(
      keys(
        chargeTimeline(
          { ...base, attendanceOnly: true, approvedAt: "2026-12-16T14:32:00Z" },
          NOW,
        ),
      ),
    ).toEqual(["proposed:done", "approved:done", "visit:next"]);
  });

  it("cancelado o vencido: ahí termina", () => {
    expect(keys(chargeTimeline({ ...base, status: "cancelled" }, NOW))).toEqual(
      ["proposed:done", "cancelled:off"],
    );
    expect(keys(chargeTimeline({ ...base, status: "expired" }, NOW))).toEqual([
      "proposed:done",
      "expired:off",
      "visit:next",
    ]);
  });

  it("la asistencia cierra el registro", () => {
    const paid = {
      ...base,
      status: "verified" as const,
      verifiedAt: "2026-12-16T14:40:00Z",
      appointmentAt: "2026-12-16T16:00:00Z",
    };
    expect(
      chargeTimeline({ ...paid, attendance: "attended" }, NOW).at(-1),
    ).toMatchObject({ label: "Vino a su cita", state: "done" });
    expect(
      chargeTimeline({ ...paid, attendance: "missed" }, NOW).at(-1),
    ).toMatchObject({ label: "No vino a su cita", state: "off" });
    expect(chargeTimeline(paid, NOW).at(-1)).toMatchObject({
      label: "La cita ya pasó",
    });
  });
});
