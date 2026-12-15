import type { Charge } from "../api/types";

/** «Van X de Y · $ confirmado»: solo cuenta lo que la API marca verified. */
export function daySummary(items: Charge[]) {
  const counted = items.filter((c) => c.status !== "cancelled");
  const paid = counted.filter((c) => c.status === "verified");
  return {
    paid: paid.length,
    total: counted.length,
    confirmedMinor: paid.reduce((sum, c) => sum + c.amountMinor, 0),
    pending: counted.filter(
      (c) => c.status === "pending" || c.status === "unknown",
    ),
  };
}
