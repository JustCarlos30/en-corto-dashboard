import { describe, expect, it } from "vitest";
import { PREF_FOR_PUSH, PUSH_PREFS, withPrefDefaults } from "./notifications";

describe("preferencias de push", () => {
  it("una por cada tipo de PushData, sin la reservada chargeUpdated", () => {
    expect(PUSH_PREFS.map((p) => [p.type, p.key])).toEqual(
      Object.entries(PREF_FOR_PUSH),
    );
    expect(PUSH_PREFS.map((p) => p.key)).not.toContain("chargeUpdated");
  });

  it("completa con las omisiones del contrato", () => {
    expect(withPrefDefaults(undefined)).toEqual({
      paymentVerified: true,
      planCreated: true,
      chatMessage: true,
      chargeUpdated: false,
      patientAlert: true,
    });
    expect(
      withPrefDefaults({
        paymentVerified: false,
        planCreated: true,
        chatMessage: true,
        chargeUpdated: false,
        patientAlert: true,
      }).paymentVerified,
    ).toBe(false);
  });
});
