import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApi } from "../api/client";
import type { Plan } from "../api/types";
import { RuntimeContext } from "../app/context";
import type { Runtime } from "../app/runtime";
import { PlanCard } from "./Planes";

const BASE = "https://api.test/v1";

function makePlan(): Plan {
  return {
    id: "plan_9",
    status: "pending",
    source: "assistant",
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
    steps: [
      {
        n: 1,
        kind: "remind",
        summary: "Recordarle a Luis Peña su pago.",
        state: "pending",
      },
      {
        n: 2,
        kind: "charge",
        summary: "Cobrar a Ana López $550.",
        state: "pending",
      },
    ],
  };
}

function setup(plan: Plan = makePlan(), running = false) {
  const requests: Array<{ path: string; body: unknown }> = [];
  const fetch = vi.fn(async (req: Request) => {
    const text = await req.text();
    requests.push({
      path: new URL(req.url).pathname,
      body: text ? JSON.parse(text) : undefined,
    });
    if (req.url.endsWith("/reject")) return new Response(null, { status: 204 });
    return new Response(JSON.stringify({ plan: { ...plan, status: "done" } }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  });
  const runtime = { api: createApi(BASE, fetch) } as unknown as Runtime;
  const onDone = vi.fn();
  render(
    <RuntimeContext.Provider value={runtime}>
      <PlanCard plan={plan} onDone={onDone} running={running} />
    </RuntimeContext.Provider>,
  );
  return { requests, onDone };
}

afterEach(cleanup);

describe("aprobar un plan", () => {
  it("muestra los pasos y no manda nada hasta que la operadora aprueba", () => {
    const { requests } = setup();
    expect(screen.getByText("Recordarle a Luis Peña su pago.")).toBeTruthy();
    expect(screen.getAllByRole("checkbox")).toHaveLength(2);
    expect(requests).toHaveLength(0);
  });

  it("«Aprobar todo» manda el cuerpo vacío al plan correcto", async () => {
    const { requests, onDone } = setup();
    await userEvent.click(screen.getByRole("button", { name: "Aprobar todo" }));
    expect(requests).toEqual([{ path: "/v1/plans/plan_9/approve", body: {} }]);
    expect(onDone).toHaveBeenCalledOnce();
  });

  it("aprueba solo los pasos seleccionados (con teclado)", async () => {
    const { requests } = setup();
    const user = userEvent.setup();
    const ana = screen.getByRole("checkbox", { name: /Cobrar a Ana/ });
    ana.focus();
    await user.keyboard(" ");
    const button = screen.getByRole("button", {
      name: "Aprobar 1 de 2",
    });
    button.focus();
    await user.keyboard("{Enter}");
    expect(requests).toEqual([
      { path: "/v1/plans/plan_9/approve", body: { steps: [1] } },
    ]);
  });

  it("sin pasos seleccionados no deja aprobar seleccionados", async () => {
    setup();
    for (const box of screen.getAllByRole("checkbox"))
      await userEvent.click(box);
    expect(
      (
        screen.getByRole("button", {
          name: "Elige qué aprobar",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
  });

  it("«Rechazar» pide confirmar (como la app) y descarta sin ejecutar pasos", async () => {
    const { requests, onDone } = setup();
    await userEvent.click(screen.getByRole("button", { name: "Rechazar" }));
    expect(
      screen.getByText("¿Rechazarlo? No se hace ningún paso."),
    ).toBeTruthy();
    expect(requests).toEqual([]);
    await userEvent.click(screen.getByRole("button", { name: "No" }));
    expect(requests).toEqual([]);
    await userEvent.click(screen.getByRole("button", { name: "Rechazar" }));
    await userEvent.click(screen.getByRole("button", { name: "Sí, rechazar" }));
    expect(requests).toEqual([
      { path: "/v1/plans/plan_9/reject", body: undefined },
    ]);
    expect(onDone).toHaveBeenCalledWith(null);
  });

  it("un plan vencido no se puede aprobar", () => {
    setup({
      ...makePlan(),
      expiresAt: new Date(Date.now() - 1000).toISOString(),
    });
    expect(screen.queryByRole("button", { name: "Aprobar todo" })).toBeNull();
    expect(screen.getByText("Venció")).toBeTruthy();
  });
});

describe("plan aprobado que el worker sigue ejecutando", () => {
  it("no deja volver a aprobar y avisa que está en curso", () => {
    const { requests } = setup(makePlan(), true);
    expect(screen.queryByRole("button", { name: "Aprobar todo" })).toBeNull();
    expect(screen.getByText("Ejecutando…")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain("Aprobado");
    expect(requests).toHaveLength(0);
  });
});
