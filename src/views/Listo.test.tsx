import { act, cleanup, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { markOnboarding } from "../lib/onboarding";
import { mountApp, resetApp } from "../test/harness";

afterEach(() => {
  cleanup();
  resetApp();
  vi.restoreAllMocks();
});

const NEW_PHONE = "5599990000";
const CLABE = "032180000118359719";

/** El alta es una plática: cada respuesta se escribe y se manda. */
async function signUp(user: Awaited<ReturnType<typeof mountApp>>["user"]) {
  const say = async (label: string, value: string) => {
    await user.type(await screen.findByLabelText(label), value);
    await user.click(screen.getByRole("button", { name: "Enviar" }));
  };
  await say("Tu nombre", "Mariana Soto");
  await say("Consultorio", "Nutrición Soto");
  await user.click(
    await screen.findByRole("button", { name: "Prefiero no decirlo" }),
  );
  await say("Precio de la consulta (pesos)", "700");
  await user.click(
    await screen.findByRole("button", { name: "No pido anticipo" }),
  );
  await say("CLABE (18 dígitos)", CLABE);
  await say("Titular de la cuenta", "Mariana Soto Ruiz");
  await user.click(
    await screen.findByRole("button", { name: "Sí, activar mi cuenta" }),
  );
}

describe("Después del alta: deja lista tu cuenta", () => {
  it("el alta termina en un paso con dos tarjetas, sin mandar nada por WhatsApp", async () => {
    const { user } = await mountApp({ path: "/", phone: NEW_PHONE });
    await signUp(user);
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Deja lista tu cuenta",
      }),
    ).toBeTruthy();
    const bank = screen
      .getByRole("heading", { name: "Tu cuenta bancaria" })
      .closest("section") as HTMLElement;
    expect(within(bank).getByText("Por registrar")).toBeTruthy();
    expect(within(bank).getByText(/•••• 9719/)).toBeTruthy();
    const calendar = screen
      .getByRole("heading", { name: "Tu calendario" })
      .closest("section") as HTMLElement;
    expect(
      await within(calendar).findByRole("button", { name: "Conectar" }),
    ).toBeTruthy();
    expect(screen.queryByText(/Vincular Google/)).toBeNull();
    expect(screen.queryByText(/escribe .* a WhatsApp/i)).toBeNull();
  });

  it("una cuenta nueva empieza vacía, con primeros pasos y sin planes ni pacientes", async () => {
    const { user } = await mountApp({ path: "/", phone: NEW_PHONE });
    await signUp(user);
    await user.click(
      await screen.findByRole("link", { name: "Ahora no, ir al chat" }),
    );
    expect(
      await screen.findByText("Si vas empezando, esto ayuda:"),
    ).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Guarda a tu primer paciente" }),
    ).toBeTruthy();
    // Paso opcional: el alma del equipo.
    expect(
      screen.getByRole("link", { name: "el alma de tu equipo" }),
    ).toBeTruthy();
    expect(screen.queryByText(/planes? por aprobar/i)).toBeNull();
    expect(screen.queryByText(/Van \d+ de/)).toBeNull();
  });

  it("un registro rechazado se corrige o se reintenta aquí y se ve activo sin recargar", async () => {
    const { user, backend } = await mountApp({ path: "/", phone: NEW_PHONE });
    await signUp(user);
    const bank = (
      await screen.findByRole("heading", { name: "Tu cuenta bancaria" })
    ).closest("section") as HTMLElement;
    await screen.findByText("En vivo");
    await act(async () => backend.settleBank("pendiente", NEW_PHONE));
    expect(await within(bank).findByText("En revisión")).toBeTruthy();
    await act(async () => backend.settleBank("rechazada", NEW_PHONE));
    expect(await within(bank).findByText("Rechazada")).toBeTruthy();
    expect(
      within(bank).getByRole("button", { name: "Corregir CLABE" }),
    ).toBeTruthy();
    await user.click(
      within(bank).getByRole("button", { name: "Reintentar registro" }),
    );
    expect(await within(bank).findByText("Por registrar")).toBeTruthy();
    await act(async () => backend.settleBank("activa", NEW_PHONE));
    expect(await within(bank).findByText("Activa")).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Listo, ir al chat" }),
    ).toBeTruthy();
  });

  it("se puede saltar: «Ahora no» lleva al chat", async () => {
    const { user } = await mountApp({ path: "/", phone: NEW_PHONE });
    await signUp(user);
    await user.click(
      await screen.findByRole("link", { name: "Ahora no, ir al chat" }),
    );
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Chat con tu equipo",
      }),
    ).toBeTruthy();
    // Y no vuelve a llevarla: es una sola vez.
    expect(
      screen.queryByRole("heading", { name: "Deja lista tu cuenta" }),
    ).toBeNull();
  });

  it("el calendario se conecta desde este paso con el mismo flujo", async () => {
    const popup = { closed: false, close: vi.fn(), location: { href: "" } };
    vi.spyOn(window, "open").mockReturnValue(popup as unknown as Window);
    const { user } = await mountApp({ path: "/", phone: NEW_PHONE });
    await signUp(user);
    await user.click(await screen.findByRole("button", { name: "Conectar" }));
    await vi.waitFor(() =>
      expect(popup.location.href).toContain("#conexion=autorizado"),
    );
    expect(
      screen.getByText("Termina la autorización en la ventana de Google."),
    ).toBeTruthy();
  });

  it("solo una vez después del alta: la marca se consume", async () => {
    markOnboarding();
    await mountApp({ path: "/" });
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Deja lista tu cuenta",
      }),
    ).toBeTruthy();
    cleanup();
    resetApp();
    await mountApp({ path: "/" });
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Chat con tu equipo",
      }),
    ).toBeTruthy();
  });

  it("también se llega desde la dirección /listo con cuenta de demo", async () => {
    await mountApp({ path: "/listo" });
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Deja lista tu cuenta",
      }),
    ).toBeTruthy();
    expect(await screen.findByText("Activa")).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Listo, ir al chat" }),
    ).toBeTruthy();
  });
});
