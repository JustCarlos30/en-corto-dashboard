import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mountApp, resetApp } from "../test/harness";

afterEach(() => {
  cleanup();
  resetApp();
});

async function pickPatient(
  user: Awaited<ReturnType<typeof mountApp>>["user"],
  search: string,
  name: RegExp,
) {
  await user.type(await screen.findByLabelText("Buscar paciente"), search);
  await user.click(await screen.findByRole("button", { name }));
}

describe("Nuevo: cobrar", () => {
  it("propone el cobro, lleva a Por aprobar y recién al aprobar se crea", async () => {
    const { user, seen } = await mountApp({ path: "/nuevo" });
    await pickPatient(user, "Ana", /Ana López/);
    // El importe llega con el precio de la consulta del perfil.
    expect(
      (screen.getByLabelText("Importe ($)") as HTMLInputElement).value,
    ).toBe("550");
    await user.click(screen.getByRole("button", { name: "Preparar plan" }));

    // Va a Por aprobar con el plan pendiente: nada se cobró todavía.
    expect(
      await screen.findByRole("heading", { level: 1, name: "Por aprobar" }),
    ).toBeTruthy();
    expect(await screen.findByText(/Plan listo/)).toBeTruthy();
    expect(await screen.findByText(/\$550\.00 a Ana López/)).toBeTruthy();
    const created = seen.find(
      (r) => r.method === "POST" && r.path === "/v1/plans",
    );
    expect(created).toBeTruthy();
    expect(
      seen.some((r) => r.method === "POST" && r.path === "/v1/charges"),
    ).toBe(false);

    // Hay también un pedido de un paciente: se aprueba el de la app.
    const card = (
      await screen.findByRole("heading", { name: "Lo que pediste tú" })
    ).closest("article") as HTMLElement;
    await user.click(
      within(card).getByRole("button", { name: "Aprobar todo" }),
    );
    expect(await screen.findByText("Plan aprobado")).toBeTruthy();
    expect(
      await screen.findByText(/Cobro enviado/, { exact: false }),
    ).toBeTruthy();
  });

  it("valida antes de mandar nada y deja el foco en el primer error", async () => {
    const { user, seen } = await mountApp({ path: "/nuevo" });
    const amount = await screen.findByLabelText("Importe ($)");
    await user.clear(amount);
    await user.type(amount, "abc");
    await user.click(screen.getByRole("button", { name: "Preparar plan" }));

    expect(await screen.findByText("Elige a quién se le cobra.")).toBeTruthy();
    expect(
      screen.getByText("Escribe un importe, por ejemplo 550 o 550.50."),
    ).toBeTruthy();
    const search = screen.getByLabelText("Buscar paciente");
    expect(search.getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(search);
    expect(amount.getAttribute("aria-invalid")).toBe("true");
    expect(
      seen.some((r) => r.method === "POST" && r.path === "/v1/plans"),
    ).toBe(false);
  });

  it("revisa el concepto y que el anticipo sea menor que el importe", async () => {
    const { user } = await mountApp({ path: "/nuevo" });
    await pickPatient(user, "Ana", /Ana López/);
    const concept = screen.getByLabelText("Concepto");
    await user.clear(concept);
    await user.type(concept, "a|b");
    await user.type(screen.getByLabelText(/Anticipo/), "600");
    await user.click(screen.getByRole("button", { name: "Preparar plan" }));
    expect(
      await screen.findByText("No uses «|» ni «;» en el concepto."),
    ).toBeTruthy();
    expect(
      screen.getByText("El anticipo debe ser menor que el importe."),
    ).toBeTruthy();
  });

  it("no deja elegir a un paciente sin permiso de cobros", async () => {
    const { user } = await mountApp({ path: "/nuevo" });
    await user.type(await screen.findByLabelText("Buscar paciente"), "Toño");
    const row = await screen.findByRole("button", { name: /Toño Garza/ });
    expect((row as HTMLButtonElement).disabled).toBe(true);
    expect(within(row).getByText("Sin permiso de cobros")).toBeTruthy();
  });

  it("muestra el error del servidor y no sale del formulario", async () => {
    const { user } = await mountApp({
      path: "/nuevo",
      intercept: (req) =>
        req.method === "POST" && new URL(req.url).pathname === "/v1/plans"
          ? new Response(
              JSON.stringify({
                error: { code: "unprocessable", message: "Paso 1: no va." },
              }),
              { status: 422, headers: { "content-type": "application/json" } },
            )
          : undefined,
    });
    await pickPatient(user, "Ana", /Ana López/);
    await user.click(screen.getByRole("button", { name: "Preparar plan" }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Paso 1: no va.",
    );
    expect(
      screen.getByRole("heading", { level: 1, name: "Nuevo" }),
    ).toBeTruthy();
  });

  it("avisa que preparar otro plan reemplaza al que está por aprobar", async () => {
    // La demo trae un plan pendiente del asistente.
    await mountApp({ path: "/nuevo" });
    expect(await screen.findByText(/reemplaza al anterior/)).toBeTruthy();
  });
});

describe("Nuevo: nueva cita", () => {
  it("pide una cita futura y manda «Cita» como paso", async () => {
    const { user } = await mountApp({ path: "/nuevo?tipo=cita" });
    await pickPatient(user, "Marta", /Marta Ruiz/);
    fireEvent.change(screen.getByLabelText("Día de la cita"), {
      target: { value: "2020-01-01" },
    });
    await user.click(screen.getByRole("button", { name: "Preparar plan" }));
    expect(
      await screen.findByText("La cita tiene que ser en el futuro."),
    ).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Día de la cita"), {
      target: { value: "2099-01-15" },
    });
    await user.click(screen.getByRole("button", { name: "Preparar plan" }));
    expect(await screen.findByText(/\$550\.00 a Marta Ruiz/)).toBeTruthy();
  });

  it("precarga al paciente desde su ficha", async () => {
    const { user } = await mountApp({ path: "/pacientes" });
    await user.click(
      await screen.findByRole("link", { name: /Sofía Herrera/ }),
    );
    await user.click(await screen.findByRole("link", { name: "Nueva cita" }));
    expect(await screen.findByText("Sofía Herrera")).toBeTruthy();
    expect(screen.queryByLabelText("Buscar paciente")).toBeNull();
    expect(screen.getByRole("button", { name: "Cambiar" })).toBeTruthy();
  });
});

describe("Nuevo: recordatorio y asistencia", () => {
  it("recordatorio: solo citas sin pagar y hora futura", async () => {
    const { user } = await mountApp({ path: "/nuevo?tipo=recordar" });
    const select = (await screen.findByLabelText("Cita")) as HTMLSelectElement;
    const labels = Array.from(select.options).map((o) => o.textContent);
    expect(labels.some((l) => l?.includes("Luis Peña"))).toBe(true);
    // Ana ya pagó hoy: no se le recuerda nada.
    expect(
      labels.some((l) => l?.includes("Ana López") && l.includes("09:00")),
    ).toBe(false);

    await user.click(screen.getByRole("button", { name: "Preparar plan" }));
    expect(
      await screen.findByText("Elige la cita que quieres recordar."),
    ).toBeTruthy();

    const luis = Array.from(select.options).find((o) =>
      o.textContent?.includes("Luis Peña"),
    );
    await user.selectOptions(select, luis?.value ?? "");
    fireEvent.change(screen.getByLabelText("Día"), {
      target: { value: "2020-01-01" },
    });
    await user.click(screen.getByRole("button", { name: "Preparar plan" }));
    expect(
      await screen.findByText("La hora tiene que ser en el futuro."),
    ).toBeTruthy();
  });

  it("recordatorio desde Hoy: lleva a Por aprobar con el paso", async () => {
    const { user } = await mountApp({ path: "/agenda" });
    await user.click(
      await screen.findByRole("link", { name: "Recordar el pago a Luis Peña" }),
    );
    expect(
      ((await screen.findByLabelText("Cita")) as HTMLSelectElement)
        .selectedOptions[0]?.textContent,
    ).toContain("Luis Peña");
    await user.click(screen.getByRole("button", { name: "Preparar plan" }));
    expect(
      await screen.findByText(/Recordarle a Luis Peña su pago/),
    ).toBeTruthy();
  });

  it("asistencia: pide la cita y qué pasó, y la prepara", async () => {
    const { user } = await mountApp({ path: "/nuevo?tipo=asistencia" });
    await user.click(
      await screen.findByRole("button", { name: "Preparar plan" }),
    );
    expect(await screen.findByText("Elige la cita.")).toBeTruthy();
    expect(screen.getByText("Elige qué pasó.")).toBeTruthy();

    const select = screen.getByLabelText("Cita") as HTMLSelectElement;
    const luis = Array.from(select.options).find((o) =>
      o.textContent?.includes("Luis Peña"),
    );
    await user.selectOptions(select, luis?.value ?? "");
    await user.click(screen.getByRole("radio", { name: "Faltó" }));
    await user.click(screen.getByRole("button", { name: "Preparar plan" }));
    expect(await screen.findByText(/Luis Peña faltó/)).toBeTruthy();
  });
});

describe("Nuevo: reagendar", () => {
  async function pickCita(
    user: Awaited<ReturnType<typeof mountApp>>["user"],
    who: string,
  ) {
    const select = (await screen.findByLabelText("Cita")) as HTMLSelectElement;
    await vi.waitFor(() =>
      expect(
        Array.from(select.options).some((o) => o.textContent?.includes(who)),
      ).toBe(true),
    );
    const option = Array.from(select.options).find((o) =>
      o.textContent?.includes(who),
    );
    await user.selectOptions(select, option?.value ?? "");
  }

  it("prepara un paso Mover y lo deja en Por aprobar", async () => {
    const { user, seen } = await mountApp({ path: "/nuevo?tipo=reagendar" });
    expect(
      await screen.findByText(/Cambia solo la fecha y la hora/),
    ).toBeTruthy();
    await pickCita(user, "Luis Peña");
    await user.click(screen.getByRole("button", { name: "Preparar plan" }));
    expect(
      await screen.findByRole("heading", { level: 1, name: "Por aprobar" }),
    ).toBeTruthy();
    expect(await screen.findByText(/Mover la cita de Luis Peña/)).toBeTruthy();
    expect(
      seen.some((r) => r.method === "POST" && r.path === "/v1/plans"),
    ).toBe(true);
    // Ya no manda al chat.
    expect(seen.some((r) => r.path === "/v1/chat/messages")).toBe(false);
  });

  it("manda la línea «Mover <id> | <fecha con zona>»", async () => {
    let steps: string[] = [];
    const { user } = await mountApp({
      path: "/nuevo?tipo=reagendar",
      intercept: async (req) => {
        if (req.method === "POST" && new URL(req.url).pathname === "/v1/plans")
          steps = ((await req.json()) as { steps: string[] }).steps;
        return undefined;
      },
    });
    await pickCita(user, "Luis Peña");
    fireEvent.change(screen.getByLabelText("Nuevo día"), {
      target: { value: "2099-01-15" },
    });
    fireEvent.change(screen.getByLabelText("Nueva hora (CDMX)"), {
      target: { value: "11:30" },
    });
    await user.click(screen.getByRole("button", { name: "Preparar plan" }));
    await vi.waitFor(() => expect(steps).toHaveLength(1));
    expect(steps[0]).toMatch(/^Mover \S+ \| 2099-01-15T11:30:00-06:00$/);
  });

  it("valida que la fecha sea futura y distinta antes de mandar", async () => {
    const { user, seen } = await mountApp({ path: "/nuevo?tipo=reagendar" });
    await user.click(
      await screen.findByRole("button", { name: "Preparar plan" }),
    );
    expect(
      await screen.findByText("Elige la cita que quieres mover."),
    ).toBeTruthy();
    await pickCita(user, "Luis Peña");
    fireEvent.change(screen.getByLabelText("Nuevo día"), {
      target: { value: "2020-01-01" },
    });
    await user.click(screen.getByRole("button", { name: "Preparar plan" }));
    expect(
      await screen.findByText("La fecha nueva tiene que ser en el futuro."),
    ).toBeTruthy();
    expect(
      seen.some((r) => r.method === "POST" && r.path === "/v1/plans"),
    ).toBe(false);
  });

  it("no ofrece citas canceladas ni cerradas y muestra el motivo del servidor tal cual", async () => {
    const { user } = await mountApp({
      path: "/nuevo?tipo=reagendar",
      intercept: (req) =>
        req.method === "POST" && new URL(req.url).pathname === "/v1/plans"
          ? new Response(
              JSON.stringify({
                error: {
                  code: "unprocessable",
                  message:
                    "Paso 1: no se sabe si el cobro CoDi de esa cita llegó a pey; revísalo antes de moverla para no cobrar dos veces.",
                },
              }),
              { status: 422, headers: { "content-type": "application/json" } },
            )
          : undefined,
    });
    const select = (await screen.findByLabelText("Cita")) as HTMLSelectElement;
    await vi.waitFor(() => expect(select.options.length).toBeGreaterThan(1));
    for (const option of Array.from(select.options)) {
      expect(option.textContent).not.toMatch(/Cancelado/);
    }
    await pickCita(user, "Luis Peña");
    await user.click(screen.getByRole("button", { name: "Preparar plan" }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Paso 1: no se sabe si el cobro CoDi de esa cita llegó a pey; revísalo antes de moverla para no cobrar dos veces.",
    );
  });

  it("llega preseleccionada desde el detalle de la cita", async () => {
    const { user } = await mountApp({ path: "/cobros" });
    await user.click(
      (await screen.findAllByText("Luis Peña"))[0] as HTMLElement,
    );
    await user.click(await screen.findByRole("link", { name: "Reagendar" }));
    const select = (await screen.findByLabelText("Cita")) as HTMLSelectElement;
    await vi.waitFor(() =>
      expect(select.selectedOptions[0]?.textContent).toMatch(/Luis Peña/),
    );
  });
});

describe("Nuevo: mensaje a un paciente", () => {
  it("dice de entrada cuándo se puede escribir", async () => {
    await mountApp({ path: "/nuevo?tipo=mensaje" });
    expect(
      await screen.findByText(
        /Solo se le puede escribir si el paciente te escribió en las últimas 24 horas/,
      ),
    ).toBeTruthy();
  });

  it("prepara «Mensaje <teléfono> | <texto>» para quien escribió hace poco", async () => {
    let steps: string[] = [];
    const { user } = await mountApp({
      path: "/nuevo?tipo=mensaje",
      intercept: async (req) => {
        if (req.method === "POST" && new URL(req.url).pathname === "/v1/plans")
          steps = ((await req.clone().json()) as { steps: string[] }).steps;
        return undefined;
      },
    });
    await pickPatient(user, "Luis Pe", /Luis Peña/);
    await user.type(
      screen.getByLabelText("Mensaje"),
      "¿Te queda bien a las 5?",
    );
    await user.click(screen.getByRole("button", { name: "Preparar plan" }));
    expect(
      await screen.findByRole("heading", { level: 1, name: "Por aprobar" }),
    ).toBeTruthy();
    expect(steps).toEqual(["Mensaje 5555010007 | ¿Te queda bien a las 5?"]);
    expect(await screen.findByText(/Mensaje a Luis Peña/)).toBeTruthy();
  });

  it("muestra tal cual el motivo del servidor cuando la ventana está cerrada", async () => {
    const { user } = await mountApp({ path: "/nuevo?tipo=mensaje" });
    await pickPatient(user, "Ana", /Ana López/);
    await user.type(screen.getByLabelText("Mensaje"), "Hola");
    await user.click(screen.getByRole("button", { name: "Preparar plan" }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Paso 1: la ventana de 24 h de WhatsApp con Ana López está cerrada: solo se le puede escribir si te escribió en las últimas 24 h.",
    );
  });

  it("valida vacío, largo y separadores sin mandar nada", async () => {
    const { user, seen } = await mountApp({ path: "/nuevo?tipo=mensaje" });
    await user.click(
      await screen.findByRole("button", { name: "Preparar plan" }),
    );
    expect(await screen.findByText("Elige a quién se lo mandas.")).toBeTruthy();
    expect(screen.getByText("Escribe el mensaje.")).toBeTruthy();
    await pickPatient(user, "Luis Pe", /Luis Peña/);
    fireEvent.change(screen.getByLabelText("Mensaje"), {
      target: { value: "a".repeat(251) },
    });
    await user.click(screen.getByRole("button", { name: "Preparar plan" }));
    expect(await screen.findByText("Máximo 250 letras.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Mensaje"), {
      target: { value: "a|b" },
    });
    await user.click(screen.getByRole("button", { name: "Preparar plan" }));
    expect(
      await screen.findByText("No uses «|» ni «;» en el mensaje."),
    ).toBeTruthy();
    expect(
      seen.some((r) => r.method === "POST" && r.path === "/v1/plans"),
    ).toBe(false);
  });

  it("llega con el paciente elegido desde su ficha y desde la cita", async () => {
    const { user } = await mountApp({ path: "/pacientes" });
    await user.click(
      (await screen.findAllByText("Luis Peña"))[0] as HTMLElement,
    );
    await user.click(await screen.findByRole("link", { name: "Escribirle" }));
    expect(await screen.findByText("Luis Peña")).toBeTruthy();
    expect(screen.getByLabelText("Mensaje")).toBeTruthy();
  });
});

describe("Nuevo: plan pendiente de la operadora", () => {
  it("la advertencia de reemplazo solo cuenta el carril de la operadora", async () => {
    // Con el seed hay un plan del asistente y un pedido de paciente.
    await mountApp({ path: "/nuevo" });
    expect(
      await screen.findByText(/Ya tienes un plan tuyo por aprobar/),
    ).toBeTruthy();
    cleanup();
    resetApp();
    // Si lo único pendiente es el pedido de un paciente, no hay nada que reemplazar.
    const { backend } = await mountApp({
      path: "/nuevo",
      intercept: async (req) => {
        const url = new URL(req.url);
        if (
          req.method === "GET" &&
          url.pathname === "/v1/plans" &&
          url.searchParams.get("status") === "pending"
        )
          return new Response(
            JSON.stringify({
              items: [
                {
                  id: "plan_x",
                  status: "pending",
                  source: "patient",
                  createdAt: new Date().toISOString(),
                  expiresAt: new Date(Date.now() + 60_000).toISOString(),
                  steps: [],
                },
              ],
              nextCursor: null,
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        return undefined;
      },
    });
    expect(backend).toBeTruthy();
    await screen.findByLabelText("Importe ($)");
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText(/Ya tienes un plan tuyo/)).toBeNull();
  });
});
