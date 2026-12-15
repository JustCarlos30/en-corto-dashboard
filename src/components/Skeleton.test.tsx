import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { mountApp, resetApp } from "../test/harness";
import { ListSkeleton, Skeleton, SkeletonRegion } from "./Skeleton";

afterEach(() => {
  cleanup();
  resetApp();
});

describe("esqueletos de carga", () => {
  it("la región avisa «Cargando…» a lectores de pantalla y esconde el dibujo", () => {
    render(
      <SkeletonRegion label="Cargando cobros">
        <Skeleton w="4rem" />
      </SkeletonRegion>,
    );
    const region = screen.getByTestId("skeleton");
    expect(region.getAttribute("aria-busy")).toBe("true");
    expect(screen.getByRole("status").textContent).toBe("Cargando cobros…");
    expect(
      region.querySelector(".sk")?.closest("[aria-hidden='true']"),
    ).toBeTruthy();
  });

  it("las filas usan la misma estructura de la lista real (sin salto al llegar)", () => {
    render(<ListSkeleton rows={3} />);
    expect(document.querySelectorAll("ul.list > li > .list-row")).toHaveLength(
      3,
    );
  });

  it("Pacientes: esqueleto mientras carga y la lista real al llegar", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await mountApp({
      path: "/pacientes",
      intercept: async (req) => {
        if (new URL(req.url).pathname === "/v1/patients") await gate;
        return undefined;
      },
    });
    expect(await screen.findByText("Cargando pacientes…")).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Pacientes" })).toBe(null);
    release();
    expect(await screen.findByRole("list", { name: "Pacientes" })).toBeTruthy();
    await waitFor(() =>
      expect(screen.queryByText("Cargando pacientes…")).toBe(null),
    );
  });

  it("un error no deja el esqueleto para siempre", async () => {
    await mountApp({
      path: "/pacientes",
      intercept: (req) =>
        new URL(req.url).pathname === "/v1/patients"
          ? new Response(
              JSON.stringify({ error: { code: "x", message: "Falló" } }),
              { status: 500, headers: { "content-type": "application/json" } },
            )
          : undefined,
    });
    expect(
      await screen.findByRole("button", { name: "Reintentar" }),
    ).toBeTruthy();
    expect(screen.queryByTestId("skeleton")).toBe(null);
  });
});
