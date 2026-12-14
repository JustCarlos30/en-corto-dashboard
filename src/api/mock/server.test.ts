import { afterEach, describe, expect, it } from "vitest";
import { DEMO_CODE, DEMO_PHONE } from "./seed";
import { createMockBackend, type MockBackend } from "./server";

const BASE = "https://api.test/v1";
let backend: MockBackend | null = null;

afterEach(() => {
  backend?.stop();
  backend = null;
});

async function signIn(options: Parameters<typeof createMockBackend>[0] = {}) {
  backend = createMockBackend({ payEveryMs: 0, replyDelayMs: 0, ...options });
  const b = backend;
  await b.fetch(`${BASE}/auth/otp`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ phone: DEMO_PHONE }),
  });
  const login = await b.fetch(`${BASE}/auth/otp/verify`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ phone: DEMO_PHONE, code: DEMO_CODE }),
  });
  const { accessToken } = (await login.json()) as { accessToken: string };
  const req = (path: string, init: { method?: string; body?: unknown } = {}) =>
    b.fetch(`${BASE}${path}`, {
      method: init.method ?? "GET",
      headers: {
        authorization: `Bearer ${accessToken}`,
        "content-type": "application/json",
      },
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    });
  return { b, req };
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("simulador: contrato final", () => {
  it("aprobar, rechazar y reemplazar un plan publican plan.updated", async () => {
    const { b, req } = await signIn();
    const make = async () =>
      (await (
        await req("/plans", {
          method: "POST",
          body: { steps: ["Cobrar a Ana López $550"] },
        })
      ).json()) as { id: string };
    const first = await make();
    const second = await make();
    expect(b.events()).toContainEqual({
      type: "plan.updated",
      data: { planId: first.id, status: "expired" },
    });
    expect(
      (await req(`/plans/${second.id}/approve`, { method: "POST", body: {} }))
        .status,
    ).toBe(200);
    expect(b.events()).toContainEqual({
      type: "plan.updated",
      data: { planId: second.id, status: "done" },
    });
    const third = await make();
    expect(
      (await req(`/plans/${third.id}/reject`, { method: "POST" })).status,
    ).toBe(204);
    expect(b.events()).toContainEqual({
      type: "plan.updated",
      data: { planId: third.id, status: "rejected" },
    });
  });

  it("con el worker lento: cancelar responde 202 y llega charge.updated", async () => {
    const { b, req } = await signIn({ workerMs: 20 });
    const { items } = (await (await req("/charges?status=pending")).json()) as {
      items: Array<{ id: string }>;
    };
    const id = items[0]?.id ?? "";
    const res = await req(`/charges/${id}/cancel`, { method: "POST" });
    expect(res.status).toBe(202);
    expect(((await res.json()) as { status: string }).status).toBe("pending");
    await wait(40);
    const after = (await (await req(`/charges/${id}`)).json()) as {
      status: string;
    };
    expect(after.status).toBe("cancelled");
    expect(b.events()).toContainEqual({
      type: "charge.updated",
      data: { chargeId: id, status: "cancelled" },
    });
  });

  it("con el worker lento: el plan aprobado sigue pending hasta plan.updated", async () => {
    const { b, req } = await signIn({ workerMs: 20 });
    const plan = (await (
      await req("/plans", {
        method: "POST",
        body: { steps: ["Cobrar a Ana López $550"] },
      })
    ).json()) as { id: string };
    const r = (await (
      await req(`/plans/${plan.id}/approve`, { method: "POST", body: {} })
    ).json()) as { plan: { status: string } };
    expect(r.plan.status).toBe("pending");
    await wait(40);
    expect(b.events()).toContainEqual({
      type: "plan.updated",
      data: { planId: plan.id, status: "done" },
    });
  });

  it("un solo id de paciente (publicId), el mismo en Charge", async () => {
    const { req } = await signIn();
    const patients = (await (await req("/patients")).json()) as {
      items: Array<{ id: string }>;
    };
    expect(patients.items.every((p) => /^[0-9a-f]{24}$/.test(p.id))).toBe(true);
    const ids = new Set(patients.items.map((p) => p.id));
    const charges = (await (await req("/charges")).json()) as {
      items: Array<{ patient: { id: string | null } }>;
    };
    expect(
      charges.items.every(
        (c) => c.patient.id !== null && ids.has(c.patient.id),
      ),
    ).toBe(true);
  });
});
