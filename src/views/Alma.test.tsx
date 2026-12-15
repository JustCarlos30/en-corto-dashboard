import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../api/client";
import type { Soul } from "../api/types";
import { INTRODUCTION_MAX } from "../lib/soul";
import { mountApp, resetApp } from "../test/harness";
import { SoulForm } from "./Alma";

afterEach(() => {
  cleanup();
  resetApp();
});

const BASE: Soul = {
  voice: "cercana",
  treatment: "tu",
  introduction: "",
  rules: "",
  updatedAt: null,
};

describe("SoulForm", () => {
  it("guardar está deshabilitado hasta que hay cambios", async () => {
    const user = userEvent.setup();
    render(<SoulForm initial={BASE} onSave={vi.fn()} />);
    const save = screen.getByRole("button", { name: "Guardar" });
    expect((save as HTMLButtonElement).disabled).toBe(true);
    await user.click(screen.getByRole("radio", { name: /Usted/ }));
    expect((save as HTMLButtonElement).disabled).toBe(false);
    expect(screen.getByText("Cambios sin guardar.")).toBeTruthy();
  });

  it("el ejemplo cambia con voz y trato, y dice que es un ejemplo", async () => {
    const user = userEvent.setup();
    render(<SoulForm initial={BASE} onSave={vi.fn()} />);
    const preview = screen
      .getByRole("heading", { name: /Ejemplo/ })
      .closest("aside") as HTMLElement;
    expect(within(preview).getByText(/tu cita de mañana/)).toBeTruthy();
    await user.click(screen.getByRole("radio", { name: /Directa/ }));
    await user.click(screen.getByRole("radio", { name: /Usted/ }));
    expect(
      within(preview).getByText(/su cita es mañana a las 10:00/),
    ).toBeTruthy();
  });

  it("guarda con los textos recortados y muestra guardando y guardado", async () => {
    const user = userEvent.setup();
    let finish: (s: Soul) => void = () => {};
    const onSave = vi.fn(
      () => new Promise<Soul>((resolve) => (finish = resolve)),
    );
    render(<SoulForm initial={BASE} onSave={onSave} />);
    await user.type(
      screen.getByLabelText("Presentación del consultorio"),
      "  Somos Nutrición Lozano  ",
    );
    await user.type(
      screen.getByLabelText("Reglas de trabajo"),
      "No agendo domingos",
    );
    await user.click(screen.getByRole("button", { name: "Guardar" }));
    expect(onSave).toHaveBeenCalledWith({
      voice: "cercana",
      treatment: "tu",
      introduction: "Somos Nutrición Lozano",
      rules: "No agendo domingos",
    });
    const busy = screen.getByRole("button", { name: "Guardando…" });
    expect((busy as HTMLButtonElement).disabled).toBe(true);
    finish({
      voice: "cercana",
      treatment: "tu",
      introduction: "Somos Nutrición Lozano",
      rules: "No agendo domingos",
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
    expect(await screen.findByText("Guardado.")).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: "Guardar" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });

  it("muestra el error, conserva lo escrito y deja reintentar", async () => {
    const user = userEvent.setup();
    const onSave = vi
      .fn()
      .mockRejectedValueOnce(
        new ApiError("bad_request", "Reglas inválidas.", 400),
      );
    render(<SoulForm initial={BASE} onSave={onSave} />);
    await user.click(screen.getByRole("radio", { name: /Formal/ }));
    await user.click(screen.getByRole("button", { name: "Guardar" }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Reglas inválidas.",
    );
    expect(
      (screen.getByRole("radio", { name: /Formal/ }) as HTMLInputElement)
        .checked,
    ).toBe(true);
    expect(
      (screen.getByRole("button", { name: "Guardar" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false);
  });

  it("no deja guardar una presentación demasiado larga", async () => {
    const user = userEvent.setup();
    const onSave = vi.fn();
    render(<SoulForm initial={BASE} onSave={onSave} />);
    const field = screen.getByLabelText("Presentación del consultorio");
    await user.click(field);
    await user.paste("a".repeat(INTRODUCTION_MAX + 5));
    expect(screen.getByText(/pasa por 5 caracteres/)).toBeTruthy();
    expect(field.getAttribute("aria-invalid")).toBe("true");
    expect(
      (screen.getByRole("button", { name: "Guardar" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(onSave).not.toHaveBeenCalled();
  });
});

describe("El alma de tu equipo (con el simulador)", () => {
  it("carga el alma de Mariana, guarda y lo dicho llega al servidor", async () => {
    const { user, seen } = await mountApp({ path: "/alma" });
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "El alma de tu equipo",
      }),
    ).toBeTruthy();
    const intro = (await screen.findByLabelText(
      "Presentación del consultorio",
    )) as HTMLInputElement;
    expect(intro.value).toMatch(/Nutrición Lozano/);
    expect(
      (screen.getByLabelText("Reglas de trabajo") as HTMLTextAreaElement).value,
    ).toMatch(/No agendo domingos/);
    await user.click(screen.getByRole("radio", { name: /Usted/ }));
    await user.click(screen.getByRole("button", { name: "Guardar" }));
    expect(await screen.findByText("Guardado.")).toBeTruthy();
    expect(
      seen.some((r) => r.method === "PUT" && r.path.endsWith("/soul")),
    ).toBe(true);
    // Lo honesto: lo que no cambia.
    expect(screen.getByText(/Tú apruebas todo/)).toBeTruthy();
    expect(screen.getByText(/mensajes fijos de WhatsApp/)).toBeTruthy();
  });

  it("si el servidor aún no tiene /soul (404) lo dice sin romperse", async () => {
    await mountApp({
      path: "/alma",
      intercept: (req) =>
        new URL(req.url).pathname.endsWith("/soul")
          ? new Response(null, { status: 404 })
          : undefined,
    });
    expect(await screen.findByText(/todavía no está disponible/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Guardar" })).toBeNull();
  });

  it("un error del servidor al cargar ofrece reintentar", async () => {
    await mountApp({
      path: "/alma",
      intercept: (req) =>
        new URL(req.url).pathname.endsWith("/soul")
          ? new Response(
              JSON.stringify({
                error: { code: "bad_request", message: "Algo salió mal." },
              }),
              { status: 400, headers: { "content-type": "application/json" } },
            )
          : undefined,
    });
    expect(await screen.findByText("Algo salió mal.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Reintentar" })).toBeTruthy();
  });

  it("se llega desde Ajustes y desde Tu equipo", async () => {
    const { user } = await mountApp({ path: "/ajustes" });
    await user.click(
      await screen.findByRole("link", { name: "Abrir el alma de tu equipo" }),
    );
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "El alma de tu equipo",
      }),
    ).toBeTruthy();
    await user.click(
      within(screen.getByRole("navigation", { name: "Secciones" })).getByRole(
        "link",
        { name: /^Más/ },
      ),
    );
    await user.click(
      await screen.findByRole("link", { name: /^Quién es quién/ }),
    );
    await user.click(
      await screen.findByRole("link", { name: "El alma de tu equipo" }),
    );
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "El alma de tu equipo",
      }),
    ).toBeTruthy();
  });
});
