import { describe, expect, it } from "vitest";
import { chargeClosed, pollUntil } from "./settle";

const instant = async () => {};

describe("pollUntil", () => {
  it("sondea hasta que el cobro se cierra", async () => {
    const states = ["pending", "pending", "cancelled"];
    let i = 0;
    const r = await pollUntil(async () => states[i++] ?? "", chargeClosed, {
      sleep: instant,
    });
    expect(r).toEqual({ value: "cancelled", settled: true });
  });

  it("reintenta errores y se rinde al vencer", async () => {
    let i = 0;
    const r = await pollUntil(
      async () => {
        if (i++ === 0) throw new Error("red");
        return "pending";
      },
      chargeClosed,
      { sleep: instant, intervalMs: 1000, timeoutMs: 3000 },
    );
    expect(r).toEqual({ value: "pending", settled: false });
    expect(i).toBe(3);
  });

  it("se detiene al abortar", async () => {
    const ctl = new AbortController();
    let i = 0;
    const r = await pollUntil(
      async () => {
        i++;
        ctl.abort();
        return "pending";
      },
      chargeClosed,
      { sleep: instant, signal: ctl.signal },
    );
    expect(i).toBe(1);
    expect(r.settled).toBe(false);
  });
});
