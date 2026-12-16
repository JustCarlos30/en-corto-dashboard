import { describe, expect, it } from "vitest";
import type { Charge } from "../api/types";
import { dayCount, dayLabel, dayNumber, weekDays, weekdayShort } from "./week";

const charge = (status: Charge["status"]) => ({ status }) as Charge;

describe("la semana", () => {
  it("son 7 días desde hoy, cruzando de mes y de año", () => {
    expect(weekDays("2026-12-28")).toEqual([
      "2026-12-28",
      "2026-12-29",
      "2026-12-30",
      "2026-12-31",
      "2027-01-01",
      "2027-01-02",
      "2027-01-03",
    ]);
  });

  it("cuenta las citas sin las canceladas; pagada es solo la que confirmó el banco", () => {
    expect(
      dayCount("2026-12-17", [
        charge("verified"),
        charge("pending"),
        charge("offered"),
        charge("cancelled"),
      ]),
    ).toEqual({ day: "2026-12-17", total: 3, paid: 1 });
  });

  it("nombra el día y lo lee en palabras", () => {
    expect(weekdayShort("2026-12-17")).toBe("jue");
    expect(dayNumber("2026-12-07")).toBe("7");
    expect(dayLabel({ day: "d", total: 0, paid: 0 })).toBe("sin citas");
    expect(dayLabel({ day: "d", total: 1, paid: 1 })).toBe("1 cita, 1 pagada");
    expect(dayLabel({ day: "d", total: 3, paid: 0 })).toBe(
      "3 citas, ninguna pagada",
    );
    expect(dayLabel({ day: "d", total: 3, paid: 2 })).toBe(
      "3 citas, 2 pagadas",
    );
  });
});
