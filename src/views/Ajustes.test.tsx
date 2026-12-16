import { act, cleanup, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  loadPending,
  POPUP_MESSAGE,
  parseConnectionHash,
  savePending,
} from "../lib/calendarConnect";
import { mountApp, resetApp } from "../test/harness";

afterEach(() => {
  cleanup();
  resetApp();
  vi.restoreAllMocks();
});

const posted = (seen: Array<{ method: string; path: string }>, path: string) =>
  seen.some((r) => r.method === "POST" && r.path === path);

/** Ventana emergente de mentira: guarda adónde la mandan y se puede «cerrar». */
function fakePopup() {
  return { closed: false, close: vi.fn(), location: { href: "" } };
}

/** Lo que la ventana de Google le manda a quien la abrió al volver. */
function popupReturns(
  popup: unknown,
  href: string,
  origin = window.location.origin,
) {
  const ret = parseConnectionHash(new URL(href).hash);
  const event = new MessageEvent("message", {
    origin,
    data: { type: POPUP_MESSAGE, ...ret },
  });
  Object.defineProperty(event, "source", { value: popup });
  window.dispatchEvent(event);
}

const jsonError = (status: number, message = "x") =>
  new Response(JSON.stringify({ error: { code: "unavailable", message } }), {
    status,
    headers: { "content-type": "application/json" },
  });

describe("Ajustes: conectar el calendario con bearer", () => {
  it("pide connect con return=web, guarda el binding y abre Google en una ventana", async () => {
    const popup = fakePopup();
    const open = vi
      .spyOn(window, "open")
      .mockReturnValue(popup as unknown as Window);
    let connectBody: unknown;
    const { user } = await mountApp({
      path: "/ajustes",
      mock: false,
      cookieCapable: false,
      intercept: async (req) => {
        if (new URL(req.url).pathname.endsWith("/connect"))
          connectBody = await req.json();
        return undefined;
      },
    });
    await user.click(await screen.findByRole("button", { name: "Conectar" }));
    await vi.waitFor(() => expect(popup.location.href).toContain("#conexion="));
    expect(open).toHaveBeenCalled();
    expect(connectBody).toEqual({ return: "web" });
    expect(loadPending()?.binding).toHaveLength(43);
    // Ya no dice que «no se puede»: avisa que falta terminar en Google.
    expect(screen.queryByText(/todavía no se puede conectar/)).toBeNull();
    expect(
      screen.getByText("Termina la autorización en la ventana de Google."),
    ).toBeTruthy();
  });

  it("al volver autorizado completa con state, ticket y binding y queda conectada", async () => {
    const popup = fakePopup();
    vi.spyOn(window, "open").mockReturnValue(popup as unknown as Window);
    let completeBody: Record<string, string> = {};
    const { user, seen } = await mountApp({
      path: "/ajustes",
      mock: false,
      cookieCapable: false,
      intercept: async (req) => {
        if (new URL(req.url).pathname.endsWith("/complete"))
          completeBody = (await req.json()) as Record<string, string>;
        return undefined;
      },
    });
    await user.click(await screen.findByRole("button", { name: "Conectar" }));
    await vi.waitFor(() => expect(popup.location.href).toContain("#conexion="));
    popupReturns(popup, popup.location.href);
    expect(
      await screen.findByText("Listo: Google Calendar quedó conectado."),
    ).toBeTruthy();
    expect(Object.keys(completeBody).sort()).toEqual([
      "binding",
      "state",
      "ticket",
    ]);
    expect(completeBody.binding).toHaveLength(43);
    expect(posted(seen, "/v1/connections/google-calendar/complete")).toBe(true);
    expect(
      await screen.findByRole("button", { name: "Desconectar" }),
    ).toBeTruthy();
    expect(loadPending()).toBeNull();
  });

  it("ignora mensajes de otro origen o de otra ventana", async () => {
    const popup = fakePopup();
    vi.spyOn(window, "open").mockReturnValue(popup as unknown as Window);
    const { user, seen } = await mountApp({
      path: "/ajustes",
      mock: false,
      cookieCapable: false,
    });
    await user.click(await screen.findByRole("button", { name: "Conectar" }));
    await vi.waitFor(() => expect(popup.location.href).toContain("#conexion="));
    popupReturns(popup, popup.location.href, "https://malo.example");
    popupReturns({}, popup.location.href);
    await new Promise((r) => setTimeout(r, 50));
    expect(posted(seen, "/v1/connections/google-calendar/complete")).toBe(
      false,
    );
  });

  it.each([
    ["cancelado", /Cancelaste la autorización en Google/],
    ["vencido", /La autorización venció o ya se usó/],
  ] as const)(
    "si Google vuelve %s lo dice y no completa nada",
    async (outcome, text) => {
      const popup = fakePopup();
      vi.spyOn(window, "open").mockReturnValue(popup as unknown as Window);
      const { user, seen } = await mountApp({
        path: "/ajustes",
        mock: false,
        cookieCapable: false,
        backendOptions: { calendarOutcome: () => outcome },
      });
      await user.click(await screen.findByRole("button", { name: "Conectar" }));
      await vi.waitFor(() =>
        expect(popup.location.href).toContain("#conexion="),
      );
      popupReturns(popup, popup.location.href);
      expect(await screen.findByText(text)).toBeTruthy();
      expect(posted(seen, "/v1/connections/google-calendar/complete")).toBe(
        false,
      );
      // Se puede volver a intentar.
      expect(screen.getByRole("button", { name: "Conectar" })).toBeTruthy();
    },
  );

  it.each([
    [400, /llegó incompleta/],
    [401, /Tu sesión terminó/],
    [404, /no existe/],
    [409, /ya estaba conectado/],
    [422, /venció \(dura 5 minutos\)/],
    [501, /todavía no están activadas/],
    [503, /Google no confirmó la conexión/],
  ])("un %i al completar dice algo específico", async (status, text) => {
    const popup = fakePopup();
    vi.spyOn(window, "open").mockReturnValue(popup as unknown as Window);
    const { user } = await mountApp({
      path: "/ajustes",
      mock: false,
      cookieCapable: false,
      intercept: (req) =>
        new URL(req.url).pathname.endsWith("/complete")
          ? jsonError(status)
          : undefined,
    });
    await user.click(await screen.findByRole("button", { name: "Conectar" }));
    await vi.waitFor(() => expect(popup.location.href).toContain("#conexion="));
    popupReturns(popup, popup.location.href);
    expect(await screen.findByText(text)).toBeTruthy();
  });

  it("errores al empezar: 501 y 409 con su mensaje y la ventana se cierra", async () => {
    const popup = fakePopup();
    vi.spyOn(window, "open").mockReturnValue(popup as unknown as Window);
    const { user } = await mountApp({
      path: "/ajustes",
      mock: false,
      cookieCapable: false,
      intercept: (req) =>
        new URL(req.url).pathname.endsWith("/connect")
          ? jsonError(501)
          : undefined,
    });
    await user.click(await screen.findByRole("button", { name: "Conectar" }));
    expect(
      await screen.findByText(/conexiones todavía no están activadas/),
    ).toBeTruthy();
    expect(popup.close).toHaveBeenCalled();
  });

  it("si cierra la ventana sin terminar, lo dice sin asustar", async () => {
    const popup = fakePopup();
    vi.spyOn(window, "open").mockReturnValue(popup as unknown as Window);
    const { user } = await mountApp({
      path: "/ajustes",
      mock: false,
      cookieCapable: false,
    });
    await user.click(await screen.findByRole("button", { name: "Conectar" }));
    await vi.waitFor(() => expect(popup.location.href).toContain("#conexion="));
    popup.closed = true;
    expect(
      await screen.findByText(
        /Cerraste la ventana de Google/,
        {},
        { timeout: 3000 },
      ),
    ).toBeTruthy();
  });

  it("vuelta por redirección: lee el hash, lo limpia y completa con el binding guardado", async () => {
    const state = "s".repeat(43);
    const ticket = "t".repeat(43);
    const binding = "b".repeat(43);
    savePending({
      provider: "google-calendar",
      binding,
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      from: "/ajustes",
    });
    let completeBody: unknown;
    const { seen } = await mountApp({
      path: `/#conexion=autorizado&proveedor=google-calendar&state=${state}&ticket=${ticket}`,
      mock: false,
      cookieCapable: false,
      intercept: async (req) => {
        if (new URL(req.url).pathname.endsWith("/complete")) {
          completeBody = await req.json();
          return new Response(
            JSON.stringify({
              connection: {
                provider: "google-calendar",
                name: "Google Calendar",
                state: "active",
              },
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        return undefined;
      },
    });
    expect(
      await screen.findByText("Listo: Google Calendar quedó conectado."),
    ).toBeTruthy();
    expect(completeBody).toEqual({ state, ticket, binding });
    expect(window.location.hash).toBe("");
    expect(window.location.pathname).toMatch(/\/ajustes$/);
    expect(posted(seen, "/v1/connections/google-calendar/complete")).toBe(true);
  });

  it("vuelta autorizada sin solicitud guardada: explica y no completa", async () => {
    const { seen } = await mountApp({
      path: `/#conexion=autorizado&proveedor=google-calendar&state=${"s".repeat(43)}&ticket=${"t".repeat(43)}`,
      mock: false,
      cookieCapable: false,
    });
    expect(await screen.findByText(/No encontramos la solicitud/)).toBeTruthy();
    expect(posted(seen, "/v1/connections/google-calendar/complete")).toBe(
      false,
    );
  });

  it("ida y vuelta completa contra el simulador", async () => {
    const popup = fakePopup();
    vi.spyOn(window, "open").mockReturnValue(popup as unknown as Window);
    const { user } = await mountApp({ path: "/ajustes" });
    await user.click(await screen.findByRole("button", { name: "Conectar" }));
    await vi.waitFor(() =>
      expect(popup.location.href).toContain("#conexion=autorizado"),
    );
    popupReturns(popup, popup.location.href);
    expect(await screen.findByText(/quedó conectado/)).toBeTruthy();
    expect(await screen.findByText(/l•••@gmail.com/)).toBeTruthy();
  });
});

describe("Ajustes: conectar el calendario con la cookie del panel", () => {
  it("sigue igual: connect sin cuerpo y sin binding", async () => {
    const popup = fakePopup();
    vi.spyOn(window, "open").mockReturnValue(popup as unknown as Window);
    let body = "?";
    const { user } = await mountApp({
      path: "/ajustes",
      session: "cookie",
      mock: false,
      intercept: async (req) => {
        if (new URL(req.url).pathname.endsWith("/connect")) {
          body = await req.text();
          return new Response(
            JSON.stringify({
              url: `${window.location.origin}/app/ajustes?cookie=1`,
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        return undefined;
      },
    });
    await user.click(await screen.findByRole("button", { name: "Conectar" }));
    await vi.waitFor(() => expect(popup.location.href).toContain("cookie=1"));
    expect(body).toBe("");
    expect(loadPending()).toBeNull();
  });

  it("si el api dice 501 cierra la ventana y lo explica", async () => {
    const popup = fakePopup();
    vi.spyOn(window, "open").mockReturnValue(popup as unknown as Window);
    const { user } = await mountApp({
      path: "/ajustes",
      session: "cookie",
      mock: false,
      intercept: (req) =>
        req.method === "POST" && new URL(req.url).pathname.endsWith("/connect")
          ? jsonError(501)
          : undefined,
    });
    await user.click(await screen.findByRole("button", { name: "Conectar" }));
    expect(
      await screen.findByText(/conexiones todavía no están activadas/),
    ).toBeTruthy();
    expect(popup.close).toHaveBeenCalled();
  });
});

describe("Ajustes: cuenta bancaria", () => {
  it("una sola frase de estado; explica un rechazo y lo reintenta", async () => {
    const { user, backend, seen } = await mountApp({ path: "/ajustes" });
    const bank = (
      await screen.findByRole("heading", { name: "Cuenta bancaria" })
    ).closest("section") as HTMLElement;
    // Activa: «CLABE •••• 1234 · Activa», sin segunda línea.
    expect(within(bank).getByText("Activa")).toBeTruthy();
    expect(within(bank).queryByText(/Banxico la activa/)).toBeNull();
    expect(
      within(bank).queryByRole("button", { name: "Reintentar registro" }),
    ).toBeNull();

    // El worker rechaza: llega bank.updated y la tarjeta se recarga sola.
    await act(async () => backend.settleBank("rechazada"));
    expect(
      await within(bank).findByText(/El banco no pudo dar de alta esa CLABE/),
    ).toBeTruthy();
    expect(within(bank).getByText("Rechazada")).toBeTruthy();
    expect(
      within(bank).getByRole("button", { name: "Corregir CLABE" }),
    ).toBeTruthy();

    await user.click(
      within(bank).getByRole("button", { name: "Reintentar registro" }),
    );
    expect(await within(bank).findByText("Activándose")).toBeTruthy();
    expect(
      within(bank).getByText(
        "Banxico la activa en hasta 5 días hábiles. Mientras, tus cobros entran a la cuenta de En Corto.",
      ),
    ).toBeTruthy();
    expect(posted(seen, "/v1/me/bank/retry")).toBe(true);
    expect(
      within(bank).queryByRole("button", { name: "Reintentar registro" }),
    ).toBeNull();

    // Y el worker termina: activa.
    await act(async () => backend.settleBank("activa"));
    expect(await within(bank).findByText("Activa")).toBeTruthy();
  });

  it("un 409 al reintentar dice que ya cambió y vuelve a leer el estado", async () => {
    const { user, backend } = await mountApp({
      path: "/ajustes",
      intercept: (req) =>
        new URL(req.url).pathname.endsWith("/me/bank/retry")
          ? jsonError(409, "Ya cambió.")
          : undefined,
    });
    await act(async () => backend.settleBank("rechazada"));
    const bank = (
      await screen.findByRole("heading", { name: "Cuenta bancaria" })
    ).closest("section") as HTMLElement;
    await user.click(
      await within(bank).findByRole("button", { name: "Reintentar registro" }),
    );
    expect(
      await within(bank).findByText(/Ya no se puede reintentar/),
    ).toBeTruthy();
  });

  it("corregir la CLABE manda PATCH /me y vuelve a registrar", async () => {
    const { user, backend, seen } = await mountApp({ path: "/ajustes" });
    await act(async () => backend.settleBank("rechazada"));
    const bank = (
      await screen.findByRole("heading", { name: "Cuenta bancaria" })
    ).closest("section") as HTMLElement;
    await user.click(
      await within(bank).findByRole("button", { name: "Corregir CLABE" }),
    );
    await user.type(
      within(bank).getByLabelText(/CLABE nueva/),
      "032180000118359719",
    );
    await user.click(within(bank).getByRole("button", { name: "Guardar" }));
    expect(await within(bank).findByText("Activándose")).toBeTruthy();
    expect(seen.some((r) => r.method === "PATCH" && r.path === "/v1/me")).toBe(
      true,
    );
  });
});

describe("Ajustes: aviso de pacientes", () => {
  it("la preferencia patientAlert se puede apagar", async () => {
    const { user, seen } = await mountApp({ path: "/ajustes" });
    const box = await screen.findByRole("checkbox", {
      name: /Avisos de tus clientes/,
    });
    expect((box as HTMLInputElement).checked).toBe(true);
    await user.click(box);
    await vi.waitFor(() =>
      expect(
        seen.some(
          (r) =>
            r.method === "PATCH" && r.path === "/v1/notifications/preferences",
        ),
      ).toBe(true),
    );
    expect((box as HTMLInputElement).checked).toBe(false);
  });
});

describe("Ajustes: cerrar sesión de la cookie del panel", () => {
  it("pide al servidor que borre la cookie y vuelve a la entrada", async () => {
    const { user, endCookieSession } = await mountApp({
      path: "/ajustes",
      session: "cookie",
    });
    await user.click(
      await screen.findByRole("button", { name: "Cerrar sesión" }),
    );
    expect(endCookieSession).toHaveBeenCalledOnce();
    expect(await screen.findByText("Cerraste sesión.")).toBeTruthy();
  });

  it("si el servidor no la cierra, avisa y no dice que cerró", async () => {
    const { user, endCookieSession } = await mountApp({
      path: "/ajustes",
      session: "cookie",
    });
    endCookieSession.mockRejectedValueOnce(new Error("x"));
    await user.click(
      await screen.findByRole("button", { name: "Cerrar sesión" }),
    );
    expect((await screen.findByRole("alert")).textContent).toContain(
      "Algo falló",
    );
    expect(screen.queryByText("Cerraste sesión.")).toBeNull();
  });
});

describe("Ajustes: confirmar antes de borrar", () => {
  it("olvidar un recuerdo pregunta primero y «No» no borra nada", async () => {
    const { user, seen } = await mountApp({ path: "/ajustes" });
    const memory = (
      await screen.findByRole("heading", {
        name: "Lo que recuerda tu equipo",
      })
    ).closest("section") as HTMLElement;
    const forget = (
      await within(memory).findAllByRole("button", {
        name: "Olvidar",
      })
    )[0] as HTMLElement;
    await user.click(forget);
    expect(within(memory).getByText(/¿Olvidar «/)).toBeTruthy();
    expect(seen.some((r) => r.method === "DELETE")).toBe(false);

    await user.click(within(memory).getByRole("button", { name: "No" }));
    expect(seen.some((r) => r.method === "DELETE")).toBe(false);
    expect(document.activeElement).toBe(
      within(memory).getAllByRole("button", { name: "Olvidar" })[0],
    );

    const before = within(memory).getAllByRole("button", {
      name: "Olvidar",
    }).length;
    await user.click(
      within(memory).getAllByRole("button", {
        name: "Olvidar",
      })[0] as HTMLElement,
    );
    await user.click(
      within(memory).getByRole("button", { name: "Sí, olvidar" }),
    );
    await vi.waitFor(() =>
      expect(
        within(memory).getAllByRole("button", { name: "Olvidar" }).length,
      ).toBe(before - 1),
    );
    expect(seen.some((r) => r.method === "DELETE")).toBe(true);
  });

  it("cerrar la sesión de otro dispositivo pide confirmar", async () => {
    const { user, seen } = await mountApp({ path: "/ajustes" });
    const sessions = (
      await screen.findByRole("heading", {
        name: "Sesiones abiertas",
      })
    ).closest("section") as HTMLElement;
    await user.click(
      await within(sessions).findByRole("button", { name: "Cerrar" }),
    );
    expect(within(sessions).getByText(/¿Cerrar la sesión de/)).toBeTruthy();
    expect(seen.some((r) => r.method === "DELETE")).toBe(false);
    await user.click(
      within(sessions).getByRole("button", { name: "Sí, cerrar" }),
    );
    await vi.waitFor(() =>
      expect(seen.some((r) => r.method === "DELETE")).toBe(true),
    );
  });
});

describe("Ajustes con una cuenta de solo Google (sin teléfono)", () => {
  const me = {
    operatorId: "op_g",
    businessId: "biz_g",
    phone: null,
    channel: "en-corto",
    profile: {
      name: "Ana",
      clinic: "Consultorio Ana",
      priceMinor: 50_000,
      depositMinor: 0,
      clabeMasked: "•••• 9719",
      holder: "Ana Pérez",
    },
  };

  it.each([
    ["con perfil", me],
    ["de plataforma, sin perfil", { ...me, profile: null }],
  ])("%s: no muestra teléfono ni «null» y no falla", async (_name, body) => {
    await mountApp({
      path: "/ajustes",
      intercept: (req) =>
        new URL(req.url).pathname === "/v1/me"
          ? new Response(JSON.stringify(body), {
              status: 200,
              headers: { "content-type": "application/json" },
            })
          : undefined,
    });
    expect(
      await screen.findByRole("heading", { name: "Ajustes" }),
    ).toBeTruthy();
    expect(screen.queryByText(/Teléfono \(tu cuenta\)/)).toBe(null);
    expect(document.body.textContent).not.toMatch(/null/);
  });
});

describe("Ajustes: el anticipo del perfil", () => {
  it("cambia de fijo a porcentaje y manda los dos campos (el fijo en 0)", async () => {
    const patches: unknown[] = [];
    const { user } = await mountApp({
      path: "/ajustes",
      intercept: async (req) => {
        if (req.method === "PATCH" && new URL(req.url).pathname === "/v1/me")
          patches.push(await req.json());
        return undefined;
      },
    });
    const perfil = (await screen.findByRole("heading", { name: "Perfil" }))
      .parentElement as HTMLElement;
    expect(within(perfil).getByText("$200 fijo")).toBeTruthy();
    await user.click(within(perfil).getByRole("button", { name: "Editar" }));
    await user.click(
      within(perfil).getByRole("radio", { name: /Un porcentaje/ }),
    );
    await user.click(within(perfil).getByRole("radio", { name: "30 %" }));
    expect(
      within(perfil).getByText("Tu paciente verá: Anticipo $165 · Total $550"),
    ).toBeTruthy();
    await user.click(within(perfil).getByRole("button", { name: "Guardar" }));
    expect(
      await within(perfil).findByText("30 % del total ($165)"),
    ).toBeTruthy();
    expect(patches).toEqual([{ depositMinor: 0, depositPercent: 30 }]);
  });
});

describe("Ajustes: avisar de citas sin confirmar", () => {
  const picked = () =>
    screen
      .getAllByRole("radio")
      .filter((r) => (r as HTMLInputElement).name === "unconfirmed-hours")
      .find((r) => (r as HTMLInputElement).checked);

  it("muestra las cuatro opciones y la explicación, y guarda con PATCH /me solo con ese campo", async () => {
    let body: unknown;
    const { user, seen } = await mountApp({
      path: "/ajustes",
      intercept: async (req) => {
        if (req.method === "PATCH" && new URL(req.url).pathname === "/v1/me")
          body = await req.json();
        return undefined;
      },
    });
    const group = await screen.findByRole("group", {
      name: "Avisarme de citas sin confirmar",
    });
    for (const label of [
      "Apagado",
      "1 hora antes",
      "2 horas antes",
      "3 horas antes",
    ])
      expect(within(group).getByRole("radio", { name: label })).toBeTruthy();
    expect(
      within(group).getByText(/Si tu paciente no confirma antes de ese tiempo/),
    ).toBeTruthy();
    expect(picked()?.parentElement?.textContent).toBe("2 horas antes");

    await user.click(
      within(group).getByRole("radio", { name: "3 horas antes" }),
    );
    await vi.waitFor(() => expect(body).toEqual({ unconfirmedAlertHours: 3 }));
    expect(seen.some((r) => r.method === "PATCH" && r.path === "/v1/me")).toBe(
      true,
    );
    await vi.waitFor(() =>
      expect(picked()?.parentElement?.textContent).toBe("3 horas antes"),
    );
  });

  it("si el servidor lo rechaza vuelve al valor anterior y muestra su mensaje tal cual", async () => {
    const { user } = await mountApp({
      path: "/ajustes",
      intercept: (req) =>
        req.method === "PATCH" && new URL(req.url).pathname === "/v1/me"
          ? jsonError(
              422,
              "El aviso de citas sin confirmar es 0 (apagado), 1, 2 o 3 horas antes.",
            )
          : undefined,
    });
    const group = await screen.findByRole("group", {
      name: "Avisarme de citas sin confirmar",
    });
    await user.click(within(group).getByRole("radio", { name: "Apagado" }));
    expect(
      await screen.findByText(
        "El aviso de citas sin confirmar es 0 (apagado), 1, 2 o 3 horas antes.",
      ),
    ).toBeTruthy();
    expect(picked()?.parentElement?.textContent).toBe("2 horas antes");
  });

  it("un servidor anterior sin el campo se ve como apagado", async () => {
    await mountApp({
      path: "/ajustes",
      intercept: (req) =>
        req.method === "GET" && new URL(req.url).pathname === "/v1/me"
          ? new Response(
              JSON.stringify({
                operatorId: "op_1",
                businessId: "biz_1",
                phone: "5512345678",
                profile: {
                  name: "Ana Prueba",
                  clinic: "Consultorio Prueba",
                  priceMinor: 55_000,
                  depositMinor: 0,
                  depositPercent: 0,
                  clabeMasked: "•••• 4019",
                  holder: "Ana Prueba",
                },
                bank: { status: "activa", canRetry: false },
                channel: "en-corto",
                clientChannel: "window",
              }),
              { headers: { "content-type": "application/json" } },
            )
          : undefined,
    });
    await screen.findByRole("group", {
      name: "Avisarme de citas sin confirmar",
    });
    expect(picked()?.parentElement?.textContent).toBe("Apagado");
  });
});

describe("Ajustes: tipo de negocio", () => {
  it("cambia el giro: lo manda en specialty y las palabras cambian", async () => {
    const { user, seen } = await mountApp({ path: "/ajustes" });
    const perfil = (
      await screen.findByRole("heading", { name: "Perfil" })
    ).closest("section") as HTMLElement;
    // «Nutrición» (texto libre de antes) cuenta como consultorio y no se pierde.
    // «Consultorio»: el nombre del campo y el tipo de negocio.
    expect(within(perfil).getAllByText("Consultorio")).toHaveLength(2);
    expect(within(perfil).getByText("Nutrición")).toBeTruthy();
    expect(within(perfil).getByText("Precio por consulta")).toBeTruthy();
    await user.click(within(perfil).getByRole("button", { name: "Editar" }));
    await user.selectOptions(within(perfil).getByRole("combobox"), "clases");
    await user.click(within(perfil).getByRole("button", { name: "Guardar" }));
    expect(await within(perfil).findByText("Perfil guardado.")).toBeTruthy();
    expect(within(perfil).getByText("Clases o asesorías")).toBeTruthy();
    expect(within(perfil).getByText("Negocio")).toBeTruthy();
    expect(within(perfil).getByText("Precio por clase")).toBeTruthy();
    expect(seen.some((r) => r.method === "PATCH" && r.path === "/v1/me")).toBe(
      true,
    );
    expect(localStorage.getItem("en-corto.giro")).toBe("clases");
    expect(
      screen.getByText(/cómo le habla tu equipo a tus alumnos/),
    ).toBeTruthy();
  });
});
