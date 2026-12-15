import { cleanup, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { mountApp, resetApp } from "../test/harness";

afterEach(() => {
  cleanup();
  resetApp();
});

const patient = (n: number) => ({
  id: `665f1c2a9b3e4d00000000${n.toString(16).padStart(2, "0")}`,
  alias: `Paciente ${n}`,
  phone: `55000000${String(n).padStart(2, "0")}`,
  consent: true,
  reminders: true,
});

function paged(requests: Array<string | null>) {
  return (req: Request) => {
    const url = new URL(req.url);
    if (req.method !== "GET" || url.pathname !== "/v1/patients")
      return undefined;
    const cursor = url.searchParams.get("cursor");
    requests.push(cursor);
    const body =
      cursor === "page-2"
        ? { items: [patient(3), patient(4)], nextCursor: null }
        : { items: [patient(1), patient(2)], nextCursor: "page-2" };
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
}

describe("Pacientes: cargar más", () => {
  it("usa nextCursor para traer la siguiente página y la agrega", async () => {
    const cursors: Array<string | null> = [];
    const { user } = await mountApp({
      path: "/pacientes",
      intercept: paged(cursors),
    });
    expect(await screen.findByText("Paciente 2")).toBeTruthy();
    expect(screen.queryByText("Paciente 3")).toBeNull();

    await user.click(screen.getByRole("button", { name: "Cargar más" }));
    expect(await screen.findByText("Paciente 4")).toBeTruthy();
    expect(screen.getByText("Paciente 1")).toBeTruthy();
    expect(cursors).toEqual([null, "page-2"]);
    // Ya no hay más páginas.
    expect(screen.queryByRole("button", { name: "Cargar más" })).toBeNull();
  });

  it("si falla la segunda página avisa y deja lo que ya se veía", async () => {
    let calls = 0;
    const { user } = await mountApp({
      path: "/pacientes",
      intercept: (req) => {
        const url = new URL(req.url);
        if (url.pathname !== "/v1/patients") return undefined;
        calls += 1;
        return calls === 1
          ? new Response(
              JSON.stringify({ items: [patient(1)], nextCursor: "page-2" }),
              { status: 200, headers: { "content-type": "application/json" } },
            )
          : new Response(null, { status: 500 });
      },
    });
    await screen.findByText("Paciente 1");
    await user.click(screen.getByRole("button", { name: "Cargar más" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByText("Paciente 1")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Cargar más" })).toBeTruthy();
  });
});
