// La bienvenida después del alta («Conecta tus herramientas» y «Listo») y el
// primer uso del chat, contra el simulador.
import { act, cleanup, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  loadPending,
  POPUP_MESSAGE,
  parseConnectionHash,
  savePending,
} from "../lib/calendarConnect";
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
  await user.click(await screen.findByRole("button", { name: /^Consultorio/ }));
  await answer("¿Cómo se llama tu consultorio?", "Nutrición Soto");
  await answer("¿Cuánto cobras por consulta?", "700");
  await user.click(
    await screen.findByRole("radio", { name: /No, que paguen todo/ }),
  );
  await user.click(screen.getByRole("button", { name: "Continuar" }));
  await answer("Tu CLABE", CLABE);
  await user.click(
    await screen.findByRole("button", { name: "Sí, a nombre de Mariana Soto" }),
  );
  await user.click(
    await screen.findByRole("button", { name: "Activar mi cuenta" }),
  );
  return screen.findByRole("heading", {
    level: 1,
    name: "Conecta tus herramientas",
  });
}

/** Alta completa y «Lo hago después»: «Listo». */
async function toListo(user: User) {
  await signUp(user);
  await user.click(
    await screen.findByRole("button", { name: "Lo hago después" }),
  );
  return screen.findByRole("heading", { level: 1, name: "Listo, Mariana." });
}

/** Ventana emergente de mentira: guarda adónde la mandan. */
function fakePopup() {
  return { closed: false, close: vi.fn(), location: { href: "" } };
}

/** Lo que la ventana de Google le manda a quien la abrió al volver. */
function popupReturns(popup: unknown, href: string) {
  const ret = parseConnectionHash(new URL(href).hash);
  const event = new MessageEvent("message", {
    origin: window.location.origin,
    data: { type: POPUP_MESSAGE, ...ret },
  });
  Object.defineProperty(event, "source", { value: popup });
  window.dispatchEvent(event);
}

const REMINDER = /Tu agenda la conectas cuando quieras en/;

describe("conecta tus herramientas", () => {
  it("sale justo después de activar, sin «N de 7» ni «Salir»", async () => {
    const { user } = await mountApp({ phone: NEW_PHONE });
    await signUp(user);
    expect(
      screen.getByText("Opcional. Puedes hacerlo después en Conectores."),
    ).toBeTruthy();
    const agenda = screen.getByRole("region", { name: "Agenda" });
    expect(within(agenda).getByText("Google Calendar")).toBeTruthy();
    expect(
      within(agenda).getByText(
        "Ve tus citas aquí. Solo cambia algo si tú apruebas.",
      ),
    ).toBeTruthy();
    expect(
      await within(agenda).findByRole("button", { name: "Conectar" }),
    ).toBeTruthy();
    // Outlook: «Pronto», sin nada que tocar.
    expect(within(agenda).getByText("Outlook Calendar, pronto")).toBeTruthy();
    expect(within(agenda).getAllByRole("button")).toHaveLength(1);
    expect(screen.queryByText(/Gmail|Drive/)).toBeNull();
    expect(screen.queryByText(/de 7/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Salir" })).toBeNull();
    expect(screen.queryByRole("navigation", { name: "Secciones" })).toBeNull();
    expect(screen.queryByText("En vivo")).toBeNull();
    expect(screen.queryByRole("button", { name: "Continuar" })).toBeNull();
  });

  it("«Lo hago después» lleva a «Listo»", async () => {
    const { user } = await mountApp({ phone: NEW_PHONE });
    expect(await toListo(user)).toBeTruthy();
    expect(window.location.pathname).toMatch(/\/bienvenida\/listo$/);
  });

  it("conectar: «Conectado» en lugar del botón y «Continuar» a «Listo»", async () => {
    const popup = fakePopup();
    vi.spyOn(window, "open").mockReturnValue(popup as unknown as Window);
    const { user } = await mountApp({ phone: NEW_PHONE });
    await signUp(user);
    await user.click(await screen.findByRole("button", { name: "Conectar" }));
    await vi.waitFor(() =>
      expect(popup.location.href).toContain("#conexion=autorizado"),
    );
    popupReturns(popup, popup.location.href);
    expect(await screen.findByText("Conectado")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Conectar" })).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Lo hago después" }),
    ).toBeNull();
    // Sigue en el paso: no se salta a «Listo».
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "Conecta tus herramientas",
      }),
    ).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Continuar" }));
    expect(
      await screen.findByRole("heading", { level: 1, name: "Listo, Mariana." }),
    ).toBeTruthy();
    // Ya conectó: «Listo» no recuerda conectar la agenda.
    await screen.findByRole("link", { name: "Ir al chat" });
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByText(REMINDER)).toBeNull();
  });

  it("la vuelta de Google por redirección cae en el paso, con «Conectado»", async () => {
    const binding = "b".repeat(43);
    savePending({
      provider: "google-calendar",
      binding,
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      from: "/bienvenida",
    });
    let completed = false;
    const json = (body: unknown) =>
      new Response(JSON.stringify(body), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    const google = (state: string) => ({
      provider: "google-calendar",
      name: "Google Calendar",
      state,
    });
    await mountApp({
      path: `/#conexion=autorizado&proveedor=google-calendar&state=${"s".repeat(43)}&ticket=${"t".repeat(43)}`,
      mock: false,
      cookieCapable: false,
      intercept: (req) => {
        const path = new URL(req.url).pathname;
        if (path.endsWith("/connections/google-calendar/complete")) {
          completed = true;
          return json({ connection: google("active") });
        }
        if (path.endsWith("/connections"))
          return json({
            available: true,
            items: [google(completed ? "active" : "disconnected")],
          });
        return undefined;
      },
    });
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Conecta tus herramientas",
      }),
    ).toBeTruthy();
    expect(await screen.findByText("Conectado")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Continuar" })).toBeTruthy();
    expect(window.location.pathname).toMatch(/\/bienvenida$/);
    expect(window.location.hash).toBe("");
    expect(loadPending()).toBeNull();
  });
});

const bankLine = () =>
  screen
    .getAllByRole("status")
    .find((el) => el.textContent?.startsWith("CLABE"));

describe("bienvenida", () => {
  it("la CLABE en una línea, sin equipo ni «En vivo»", async () => {
    const { user } = await mountApp({ phone: NEW_PHONE });
    await toListo(user);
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
    // Sin bloque de calendario: ya se ofreció en el paso anterior.
    expect(screen.queryByRole("button", { name: /Conectar/ })).toBeNull();
    expect(screen.queryByText(/Google Calendar/)).toBeNull();
  });

  it("sin conectar: recuerda la agenda con un enlace a Conectores", async () => {
    const { user } = await mountApp({ phone: NEW_PHONE });
    await toListo(user);
    const line = await screen.findByText(REMINDER);
    expect(line.textContent).toBe(
      "Tu agenda la conectas cuando quieras en Conectores.",
    );
    await user.click(within(line).getByRole("link", { name: "Conectores" }));
    expect(
      await screen.findByRole("heading", { level: 1, name: "Conectores" }),
    ).toBeTruthy();
  });

  it("activa: sin la segunda línea; rechazada: el error y reintentar", async () => {
    const { user, backend } = await mountApp({ phone: NEW_PHONE });
    await toListo(user);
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
    await toListo(user);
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

  it("una sola vez por cuenta, aunque se recargue", async () => {
    markOnboarding();
    await mountApp({ path: "/" });
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Conecta tus herramientas",
      }),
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
  it("sin pacientes: «Primeros pasos» con el paso que sigue, sin sugerencias ni historial del equipo", async () => {
    const { user } = await mountApp({ phone: NEW_PHONE });
    await toListo(user);
    await user.click(screen.getByRole("link", { name: "Ir al chat" }));
    const card = (
      await screen.findByRole("heading", { name: "Primeros pasos" })
    ).closest("section") as HTMLElement;
    const steps = within(card).getAllByRole("listitem");
    expect(
      steps.map((li) => li.querySelector(".fs-title")?.firstChild?.textContent),
    ).toEqual([
      "Cuenta lista",
      "Agrega tu primer paciente",
      "Agenda y cobra tu primera cita",
      "Pídele a tu paciente que te escriba por WhatsApp",
      "Conecta tu calendario",
    ]);
    expect(within(card).getByText("0 de 4 listos")).toBeTruthy();
    expect(
      within(card).getByRole("link", { name: "Agregar a mi primer paciente" }),
    ).toBeTruthy();
    expect(
      screen.queryByRole("list", { name: "Ideas para empezar" }),
    ).toBeNull();
    expect(screen.queryByText(/Tu equipo está listo/)).toBeNull();
    expect(screen.queryByText(/alma/i)).toBeNull();
  });

  it("con plantilla de invitación (clientChannel template) no hay paso de WhatsApp", async () => {
    const { user } = await mountApp({
      phone: NEW_PHONE,
      backendOptions: { clientChannel: "template" },
    });
    await toListo(user);
    await user.click(screen.getByRole("link", { name: "Ir al chat" }));
    const card = (
      await screen.findByRole("heading", { name: "Primeros pasos" })
    ).closest("section") as HTMLElement;
    expect(within(card).queryByText(/WhatsApp/)).toBeNull();
    expect(within(card).getByText("0 de 3 listos")).toBeTruthy();
    await user.click(within(card).getByRole("button", { name: "Cerrar" }));
    expect(
      screen.queryByRole("heading", { name: "Primeros pasos" }),
    ).toBeNull();
  });

  it("con pacientes: las ideas para empezar", async () => {
    await mountApp({ path: "/" });
    await screen.findByRole("heading", { name: "Chat con tu equipo" });
    expect(
      screen.queryByRole("link", { name: "Agrega a tu primer paciente" }),
    ).toBeNull();
  });
});
