import { describe, expect, it } from "vitest";
import { MORE_MENU, RAIL, ROUTES, titleFor } from "./navigation";

describe("mapa del dashboard", () => {
  it("el riel: el chat es la casa y lleva los mismos lugares que la app", () => {
    expect(RAIL[0]).toMatchObject({ to: "/", label: "Chat" });
    expect(RAIL.map((i) => i.label)).toEqual([
      "Chat",
      "Feed",
      "Finanzas",
      "Conectores",
      "Apariencia",
      "Más",
    ]);
    // En el teléfono solo cuatro, como en la app móvil.
    expect(RAIL.filter((i) => i.phone).map((i) => i.label)).toEqual([
      "Chat",
      "Feed",
      "Finanzas",
      "Más",
    ]);
  });

  it("cada destino del riel y de «Más» es una ruta que existe", () => {
    const routes = new Set<string>(ROUTES);
    for (const item of RAIL) expect(routes.has(item.to)).toBe(true);
    for (const s of MORE_MENU)
      for (const item of s.items) expect(routes.has(item.to)).toBe(true);
  });

  it("nada se quitó: lo de antes sigue en «Más»", () => {
    const more = MORE_MENU.flatMap((s) => s.items.map((i) => i.to));
    for (const to of [
      "/planes",
      "/agenda",
      "/nuevo",
      "/pacientes",
      "/cobros",
      "/pagos",
      "/avisos",
      "/equipo",
      "/alma",
      "/historial",
      "/ajustes",
    ])
      expect(more).toContain(to);
    // Vocabulario: «Por aprobar», nunca «Planes».
    const labels = MORE_MENU.flatMap((s) => s.items.map((i) => i.label));
    expect(labels).toContain("Por aprobar");
    expect(labels).not.toContain("Planes");
  });

  it("«Contenido» (próximamente) no está en el riel ni en «Más»", () => {
    const all = [
      ...RAIL.map((i) => i.to),
      ...MORE_MENU.flatMap((s) => s.items.map((i) => i.to)),
    ];
    expect(all).not.toContain("/contenido");
  });

  it("cada ruta tiene título", () => {
    expect(titleFor("/")).toBe("Chat");
    expect(titleFor("/cobros/abc")).toBe("Cobro");
    for (const r of ROUTES.filter((r) => r !== "/" && r !== "/chat"))
      expect(titleFor(r)).not.toBe("Chat");
  });
});
