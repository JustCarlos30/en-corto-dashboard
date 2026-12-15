import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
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
  it("propone el cobro, lleva a Planes y recién al aprobar se crea", async () => {
    const { user, seen } = await mountApp({ path: "/nuevo" });
    await pickPatient(user, "Ana", /Ana López/);
    // El importe llega con el precio de la consulta del perfil.
    expect(
      (screen.getByLabelText("Importe ($)") as HTMLInputElement).value,
    ).toBe("550");
    await user.click(screen.getByRole("button", { name: "Preparar plan" }));

    // Va a Planes con el plan pendiente: nada se cobró todavía.
    expect(
      await screen.findByRole("heading", { level: 1, name: "Planes" }),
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

    await user.click(screen.getByRole("button", { name: "Aprobar todo" }));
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

  it("recordatorio desde Hoy: lleva a Planes con el paso", async () => {
    const { user } = await mountApp({ path: "/" });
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
  it("no hay paso en POST /plans: deja el mensaje escrito en el chat", async () => {
    const { user, seen } = await mountApp({ path: "/nuevo?tipo=reagendar" });
    expect(await screen.findByText(/se lo pides al asistente/)).toBeTruthy();
    const select = (await screen.findByLabelText("Cita")) as HTMLSelectElement;
    const luis = Array.from(select.options).find((o) =>
      o.textContent?.includes("Luis Peña"),
    );
    await user.selectOptions(select, luis?.value ?? "");
    await user.click(
      screen.getByRole("button", { name: "Escribirle al asistente" }),
    );
    const box = (await screen.findByLabelText(
      "Mensaje para el asistente",
    )) as HTMLTextAreaElement;
    expect(box.value).toMatch(/^Reagenda la cita de Luis Peña/);
    expect(
      seen.some((r) => r.method === "POST" && r.path === "/v1/plans"),
    ).toBe(false);
  });
});
