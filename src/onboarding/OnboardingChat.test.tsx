// El alta como plática, contra el simulador: mismas llamadas (borrador y
// confirmación) y mismas reglas que el formulario, que sigue a un clic.
import { cleanup, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mountApp, resetApp } from "../test/harness";

const NEW_PHONE = "5599990000";

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  cleanup();
  resetApp();
});

type User = Awaited<ReturnType<typeof mountApp>>["user"];

async function say(user: User, label: string, value: string) {
  await user.type(await screen.findByLabelText(label), value);
  await user.click(screen.getByRole("button", { name: "Enviar" }));
}

describe("alta por chat", () => {
  it("se presenta, muestra al equipo y pregunta tu nombre", async () => {
    await mountApp({ path: "/", phone: NEW_PHONE });
    const log = await screen.findByRole("log", { name: "Alta con tu equipo" });
    expect(within(log).getByText(/^¡Hola! Soy En Corto/)).toBeTruthy();
    const team = within(log).getByRole("list", { name: "Tu equipo" });
    expect(within(team).getAllByRole("listitem")).toHaveLength(6);
    expect(within(log).getByText(/¿Cómo te llamas\?/)).toBeTruthy();
    expect(screen.getByLabelText("Tu nombre")).toBeTruthy();
  });

  it("valida cada respuesta, enmascara la CLABE y guarda el borrador", async () => {
    const { user, seen } = await mountApp({ path: "/", phone: NEW_PHONE });
    await say(user, "Tu nombre", "M");
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Escribe tu nombre.",
    );
    await user.clear(screen.getByLabelText("Tu nombre"));
    await say(user, "Tu nombre", "Mariana Soto");
    expect(
      await screen.findByText(
        "Mucho gusto, Mariana. ¿Cómo se llama tu consultorio?",
      ),
    ).toBeTruthy();
    await say(user, "Consultorio", "Nutrición Soto");
    await user.click(
      await screen.findByRole("button", { name: "Prefiero no decirlo" }),
    );
    await say(user, "Precio de la consulta (pesos)", "700");
    await say(user, "Anticipo (pesos)", "800");
    expect((await screen.findByRole("alert")).textContent).toBe(
      "El anticipo no puede ser mayor que la consulta.",
    );
    await user.clear(screen.getByLabelText("Anticipo (pesos)"));
    await say(user, "Anticipo (pesos)", "200");
    await say(user, "CLABE (18 dígitos)", "032180000118359710");
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Esa CLABE no es válida: revisa los dígitos.",
    );
    await user.clear(screen.getByLabelText("CLABE (18 dígitos)"));
    await say(user, "CLABE (18 dígitos)", "032180000118359719");
    // En la plática la CLABE nunca se ve completa.
    expect(screen.queryByText("032180000118359719")).toBeNull();
    expect(screen.getByText("•••• 9719")).toBeTruthy();
    await say(user, "Titular de la cuenta", "Mariana Soto Ruiz");
    expect(
      await screen.findByRole("button", { name: "Sí, activar mi cuenta" }),
    ).toBeTruthy();
    expect(
      seen.some((r) => r.method === "PUT" && r.path === "/v1/signup/draft"),
    ).toBe(true);
    expect(
      seen.some((r) => r.method === "POST" && r.path === "/v1/signup/confirm"),
    ).toBe(false);
  });

  it("el formulario de siempre sigue a un clic", async () => {
    const { user } = await mountApp({ path: "/", phone: NEW_PHONE });
    await user.click(
      await screen.findByRole("button", { name: "Prefiero un formulario" }),
    );
    expect(
      await screen.findByRole("heading", {
        name: "Da de alta tu consultorio",
      }),
    ).toBeTruthy();
  });
});
