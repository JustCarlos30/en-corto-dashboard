// La bienvenida después del alta y el primer uso del chat, contra el simulador.
import { act, cleanup, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { markOnboarding } from "../lib/onboarding";
import { mountApp, resetApp } from "../test/harness";

const NEW_PHONE = "5599990000";
const CLABE = "032180000118359719";
const PENDING =
  "Banxico la activa en hasta 5 días hábiles. Mientras, tus cobros entran a la cuenta de En Corto.";

afterEach(() => {
  cleanup();
  resetApp();
  vi.restoreAllMocks();
});

type User = Awaited<ReturnType<typeof mountApp>>["user"];

async function signUp(user: User) {
  const answer = async (q: string, v: string) =>
    user.type(await screen.findByRole("textbox", { name: q }), `${v}{Enter}`);
  await answer("¿Cómo te llamas?", "Mariana Soto");
  await answer("¿Cómo se llama tu consultorio?", "Nutrición Soto");
  await answer("¿Cuánto cobras por consulta?", "700");
  await answer("Tu CLABE", CLABE);
  await user.click(
    await screen.findByRole("button", { name: "Sí, a nombre de Mariana Soto" }),
  );
  await user.click(
    await screen.findByRole("button", { name: "Activar mi cuenta" }),
  );
  return screen.findByRole("heading", { level: 1, name: "Listo, Mariana." });
}

const bankLine = () =>
  screen
    .getAllByRole("status")
    .find((el) => el.textContent?.startsWith("CLABE"));

describe("bienvenida", () => {
  it("la CLABE en una línea, sin equipo ni «En vivo»", async () => {
    const { user } = await mountApp({ phone: NEW_PHONE });
    await signUp(user);
    expect(bankLine()?.textContent).toBe(
      `CLABE •••• 9719 · Activándose${PENDING}`,
    );
    expect(screen.queryByText("En vivo")).toBeNull();
    expect(screen.queryByText(/equipo/i)).toBeNull();
    expect(screen.queryByText(/alma/i)).toBeNull();
    expect(
      screen.getByRole("link", { name: "Cobra tu primera consulta" }),
    ).toBeTruthy();
    expect(screen.getByRole("link", { name: "Ir al chat" })).toBeTruthy();
    expect(
      await screen.findByRole("button", { name: "Conectar Google Calendar" }),
    ).toBeTruthy();
    expect(
      screen.getByText(
        "Para ver tus citas aquí. Solo cambia algo si tú apruebas.",
      ),
    ).toBeTruthy();
  });

  it("activa: sin la segunda línea; rechazada: el error y reintentar", async () => {
    const { user, backend } = await mountApp({ phone: NEW_PHONE });
    await signUp(user);
    await act(async () => backend.settleBank("rechazada", NEW_PHONE));
    expect(await screen.findByText("Rechazada")).toBeTruthy();
    await user.click(
      screen.getByRole("button", { name: "Reintentar registro" }),
    );
    expect(await screen.findByText("Activándose")).toBeTruthy();
    await act(async () => backend.settleBank("activa", NEW_PHONE));
    expect(await screen.findByText("Activa")).toBeTruthy();
    expect(bankLine()?.textContent).toBe("CLABE •••• 9719 · Activa");
  });

  it("«Cobra tu primera consulta»: agrega al paciente y el chat queda escrito", async () => {
    const { user } = await mountApp({ phone: NEW_PHONE });
    await signUp(user);
    await user.click(
      screen.getByRole("link", { name: "Cobra tu primera consulta" }),
    );
    const form = await screen.findByRole("form", { name: "Agregar paciente" });
    await user.type(within(form).getByLabelText("Nombre"), "Ana López");
    await user.type(
      within(form).getByLabelText("Teléfono (10 dígitos)"),
      "5512345678",
    );
    await user.click(within(form).getByRole("checkbox"));
    await user.click(within(form).getByRole("button", { name: "Guardar" }));
    const box = (await screen.findByLabelText(
      "Mensaje para En Corto",
    )) as HTMLTextAreaElement;
    expect(box.value).toBe("Cóbrale a Ana López la consulta de hoy");
  });

  it("Google Calendar se conecta con el flujo de siempre", async () => {
    const popup = { closed: false, close: vi.fn(), location: { href: "" } };
    vi.spyOn(window, "open").mockReturnValue(popup as unknown as Window);
    const { user } = await mountApp({ phone: NEW_PHONE });
    await signUp(user);
    await user.click(
      await screen.findByRole("button", { name: "Conectar Google Calendar" }),
    );
    await vi.waitFor(() =>
      expect(popup.location.href).toContain("#conexion=autorizado"),
    );
  });

  it("una sola vez por cuenta, aunque se recargue", async () => {
    markOnboarding();
    await mountApp({ path: "/" });
    expect(
      await screen.findByRole("heading", { level: 1, name: /^Listo/ }),
    ).toBeTruthy();
    cleanup();
    // Recarga: la marca vive en localStorage (no en la pestaña).
    markOnboarding();
    const kept: [string, string][] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i) as string;
      kept.push([key, localStorage.getItem(key) ?? ""]);
    }
    resetApp();
    for (const [k, v] of kept) localStorage.setItem(k, v);
    await mountApp({ path: "/" });
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Chat con tu equipo",
      }),
    ).toBeTruthy();
  });
});

describe("primer uso del chat", () => {
  it("sin pacientes: «Agrega a tu primer paciente», sin sugerencias ni historial del equipo", async () => {
    const { user } = await mountApp({ phone: NEW_PHONE });
    await signUp(user);
    await user.click(screen.getByRole("link", { name: "Ir al chat" }));
    expect(
      await screen.findByRole("link", { name: "Agrega a tu primer paciente" }),
    ).toBeTruthy();
    expect(
      screen.queryByRole("list", { name: "Ideas para empezar" }),
    ).toBeNull();
    expect(screen.queryByText(/Tu equipo está listo/)).toBeNull();
    expect(screen.queryByText(/alma/i)).toBeNull();
  });

  it("con pacientes: las ideas para empezar", async () => {
    await mountApp({ path: "/" });
    await screen.findByRole("heading", { name: "Chat con tu equipo" });
    expect(
      screen.queryByRole("link", { name: "Agrega a tu primer paciente" }),
    ).toBeNull();
  });
});
