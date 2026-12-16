// El alta paso a paso contra el simulador: mismas llamadas de siempre (PUT del
// borrador y POST de confirmación) y la bienvenida al terminar.
import { cleanup, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ALTA_KEY } from "../lib/signup";
import { mountApp, resetApp } from "../test/harness";

const NEW_PHONE = "5599990000";
const CLABE = "032180000118359719";

afterEach(() => {
  cleanup();
  resetApp();
});

type User = Awaited<ReturnType<typeof mountApp>>["user"];

async function answer(user: User, question: string, value: string) {
  const input = await screen.findByRole("textbox", { name: question });
  await user.clear(input);
  await user.type(input, `${value}{Enter}`);
}

/** El tipo de negocio: un botón por opción, avanza al tocarlo. */
async function pickKind(user: User, kind: RegExp = /^Consultorio/) {
  await user.click(await screen.findByRole("button", { name: kind }));
}

async function toReview(user: User) {
  await answer(user, "¿Cómo te llamas?", "Mariana Lozano");
  await pickKind(user);
  await answer(user, "¿Cómo se llama tu consultorio?", "Nutrición Lozano");
  await answer(user, "¿Cuánto cobras por consulta?", "550");
  await noDeposit(user);
  await answer(user, "Tu CLABE", CLABE);
  await user.click(
    await screen.findByRole("button", {
      name: "Sí, a nombre de Mariana Lozano",
    }),
  );
  return screen.findByRole("heading", { name: "Revisa y activa" });
}

async function noDeposit(user: User) {
  await user.click(
    await screen.findByRole("radio", { name: /No, que paguen todo/ }),
  );
  await user.click(screen.getByRole("button", { name: "Continuar" }));
}

describe("alta: el anticipo", () => {
  async function toDeposit(user: User) {
    await answer(user, "¿Cómo te llamas?", "Mariana Lozano");
    await pickKind(user);
    await answer(user, "¿Cómo se llama tu consultorio?", "Nutrición Lozano");
    await answer(user, "¿Cuánto cobras por consulta?", "500");
    return screen.findByRole("heading", {
      level: 1,
      name: "¿Pides anticipo para apartar la consulta?",
    });
  }

  it("pide elegir y enseña lo que verá el paciente", async () => {
    const { user } = await mountApp({ phone: NEW_PHONE });
    await toDeposit(user);
    await user.click(screen.getByRole("button", { name: "Continuar" }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Elige una opción.",
    );
    await user.click(screen.getByRole("radio", { name: /Un porcentaje/ }));
    await user.click(screen.getByRole("radio", { name: "30 %" }));
    expect(
      screen.getByText("Tu paciente verá: Anticipo $150 · Total $500"),
    ).toBeTruthy();
    await user.click(screen.getByRole("radio", { name: /Una cantidad fija/ }));
    const box = screen.getByRole("textbox", { name: "Anticipo en pesos" });
    await user.type(box, "500");
    await user.click(screen.getByRole("button", { name: "Continuar" }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "El anticipo debe ser menor que el precio ($500).",
    );
    await user.clear(box);
    await user.type(box, "200");
    expect(
      screen.getByText("Tu paciente verá: Anticipo $200 · Total $500"),
    ).toBeTruthy();
  });

  it("manda depositPercent y muestra el 422 del servidor tal cual", async () => {
    const bodies: unknown[] = [];
    let reject = true;
    const { user } = await mountApp({
      phone: NEW_PHONE,
      intercept: async (req) => {
        if (
          new URL(req.url).pathname.endsWith("/signup/draft") &&
          req.method === "PUT"
        ) {
          bodies.push(await req.json());
          if (reject) {
            reject = false;
            return new Response(
              JSON.stringify({
                error: {
                  code: "unprocessable",
                  message:
                    "Elige un anticipo fijo o un porcentaje, no los dos.",
                },
              }),
              { status: 422, headers: { "content-type": "application/json" } },
            );
          }
        }
        return undefined;
      },
    });
    await toDeposit(user);
    await user.click(screen.getByRole("radio", { name: /Un porcentaje/ }));
    await user.click(screen.getByRole("radio", { name: "Otro" }));
    await user.type(
      screen.getByRole("textbox", { name: "Porcentaje del anticipo" }),
      "25{Enter}",
    );
    await answer(user, "Tu CLABE", CLABE);
    await user.click(
      await screen.findByRole("button", {
        name: "Sí, a nombre de Mariana Lozano",
      }),
    );
    await screen.findByRole("heading", { name: "Revisa y activa" });
    expect(screen.getByText("25 % del total ($125)")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Activar mi cuenta" }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Elige un anticipo fijo o un porcentaje, no los dos.",
    );
    expect(bodies[0]).toMatchObject({ depositMinor: 0, depositPercent: 25 });
  });
});

describe("alta paso a paso", () => {
  it("un paso por pantalla con su avance, sin chat ni equipo", async () => {
    const { user } = await mountApp({ phone: NEW_PHONE });
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "¿Cómo te llamas?",
      }),
    ).toBeTruthy();
    expect(
      screen.getByText(
        "Así te llama tu equipo. Son 7 pasos; ten a la mano tu CLABE.",
      ),
    ).toBeTruthy();
    expect(screen.getByText("1 de 7")).toBeTruthy();
    // En el paso 1 no hay atrás.
    expect(screen.queryByRole("button", { name: "Atrás" })).toBeNull();
    expect(screen.queryByRole("log")).toBeNull();
    expect(screen.queryByText(/La Agenda|El Banco/)).toBeNull();

    await user.click(screen.getByRole("button", { name: "Continuar" }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Escribe tu nombre.",
    );
    await answer(user, "¿Cómo te llamas?", "Mariana Lozano");
    expect(await screen.findByText("2 de 7")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Atrás" }));
    expect(
      (
        screen.getByRole("textbox", {
          name: "¿Cómo te llamas?",
        }) as HTMLInputElement
      ).value,
    ).toBe("Mariana Lozano");
  });

  it("precio, anticipo, CLABE con contador y dígito de control", async () => {
    const { user } = await mountApp({ phone: NEW_PHONE });
    await answer(user, "¿Cómo te llamas?", "Mariana Lozano");
    await pickKind(user);
    await answer(user, "¿Cómo se llama tu consultorio?", "Nutrición Lozano");
    expect(
      await screen.findByText(
        "Es el monto de cada cobro CoDi; lo cambias cuando quieras.",
      ),
    ).toBeTruthy();
    await answer(user, "¿Cuánto cobras por consulta?", "550");
    await noDeposit(user);
    expect(
      await screen.findByText(
        "Para que los cobros CoDi lleguen directo a tu cuenta.",
      ),
    ).toBeTruthy();
    const input = screen.getByRole("textbox", { name: "Tu CLABE" });
    await user.type(input, "032180000118");
    expect(screen.getByText("12 de 18")).toBeTruthy();
    await user.type(input, "359710{Enter}");
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Esa CLABE no es válida: revisa los dígitos.",
    );
  });

  it("titular de otra persona: aparece su campo", async () => {
    const { user } = await mountApp({ phone: NEW_PHONE });
    await answer(user, "¿Cómo te llamas?", "Mariana Lozano");
    await pickKind(user);
    await answer(user, "¿Cómo se llama tu consultorio?", "Nutrición Lozano");
    await answer(user, "¿Cuánto cobras por consulta?", "550");
    await noDeposit(user);
    await answer(user, "Tu CLABE", CLABE);
    await user.click(
      await screen.findByRole("button", { name: "No, es de otra persona" }),
    );
    await user.type(
      screen.getByLabelText("Nombre del titular, como aparece en el banco"),
      "Ana Ruiz{Enter}",
    );
    await screen.findByRole("heading", { name: "Revisa y activa" });
    expect(screen.getByText("Ana Ruiz")).toBeTruthy();
  });

  it("«Cambiar» lleva al paso y regresa a la revisión", async () => {
    const { user } = await mountApp({ phone: NEW_PHONE });
    await toReview(user);
    expect(screen.getByText("$550")).toBeTruthy();
    expect(screen.getByText("•••• 9719")).toBeTruthy();
    expect(screen.queryByText(CLABE)).toBeNull();
    await user.click(screen.getByRole("button", { name: "Cambiar negocio" }));
    await answer(user, "¿Cómo se llama tu consultorio?", "Consultorio Lozano");
    expect(
      await screen.findByRole("heading", { name: "Revisa y activa" }),
    ).toBeTruthy();
    expect(screen.getByText("Consultorio Lozano")).toBeTruthy();
  });

  it("guarda el avance sin la CLABE y retoma en el primer paso que falta", async () => {
    const { user } = await mountApp({ phone: NEW_PHONE });
    await toReview(user);
    const saved = localStorage.getItem(ALTA_KEY) ?? "";
    expect(saved).toContain("Nutrición Lozano");
    expect(saved).not.toContain(CLABE);
    cleanup();
    // Otra vez (misma compu): retoma en la CLABE, que hay que escribir de nuevo.
    const stored = saved;
    resetApp();
    localStorage.setItem(ALTA_KEY, stored);
    await mountApp({ phone: NEW_PHONE });
    expect(
      await screen.findByRole("heading", { level: 1, name: "Tu CLABE" }),
    ).toBeTruthy();
    expect(screen.getByText("6 de 7")).toBeTruthy();
    expect(
      screen.getByText("Ya teníamos •••• 9719. Escríbela completa otra vez."),
    ).toBeTruthy();
  });

  it("«Salir» pide confirmar", async () => {
    const { user } = await mountApp({ phone: NEW_PHONE });
    await user.click(await screen.findByRole("button", { name: "Salir" }));
    const ask = screen.getByRole("alertdialog", {
      name: "¿Salir del alta? Guardamos lo que llevas.",
    });
    await user.click(within(ask).getByRole("button", { name: "Seguir" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Salir" }));
    await user.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "Salir",
      }),
    );
    expect(
      await screen.findByRole("button", { name: "Entrar con Google" }),
    ).toBeTruthy();
  });

  it("«Activar mi cuenta» guarda, confirma, borra el avance y da la bienvenida", async () => {
    const { user, seen } = await mountApp({ phone: NEW_PHONE });
    await toReview(user);
    expect(screen.getByText("Nada se cobra sin tu aprobación.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Activar mi cuenta" }));
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Conecta tus herramientas",
      }),
    ).toBeTruthy();
    const put = seen.findIndex(
      (r) => r.method === "PUT" && r.path === "/v1/signup/draft",
    );
    const confirm = seen.findIndex(
      (r) => r.method === "POST" && r.path === "/v1/signup/confirm",
    );
    expect(put).toBeGreaterThan(-1);
    expect(confirm).toBeGreaterThan(put);
    expect(localStorage.getItem(ALTA_KEY)).toBeNull();
  });

  it("si falla al activar, dice por qué y deja reintentar", async () => {
    let fail = true;
    const { user } = await mountApp({
      phone: NEW_PHONE,
      intercept: (req) => {
        if (fail && new URL(req.url).pathname.endsWith("/signup/confirm")) {
          fail = false;
          return new Response(
            JSON.stringify({
              error: {
                code: "unavailable",
                message: "No disponible por ahora.",
              },
            }),
            { status: 503, headers: { "content-type": "application/json" } },
          );
        }
        return undefined;
      },
    });
    await toReview(user);
    await user.click(screen.getByRole("button", { name: "Activar mi cuenta" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Activar mi cuenta" }));
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Conecta tus herramientas",
      }),
    ).toBeTruthy();
  });
});

describe("alta: tipo de negocio", () => {
  it("pregunta el giro después del nombre, cambia las palabras y lo manda en specialty", async () => {
    const bodies: Array<Record<string, unknown>> = [];
    const { user } = await mountApp({
      phone: NEW_PHONE,
      intercept: async (req) => {
        if (
          new URL(req.url).pathname.endsWith("/signup/draft") &&
          req.method === "PUT"
        )
          bodies.push(await req.json());
        return undefined;
      },
    });
    await answer(user, "¿Cómo te llamas?", "Mariana Lozano");
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "¿Qué tipo de negocio tienes?",
      }),
    ).toBeTruthy();
    expect(screen.getByText("2 de 7")).toBeTruthy();
    // Sin elegir no avanza.
    expect(screen.queryByRole("button", { name: "Continuar" })).toBeNull();
    await pickKind(user, /^Clases o asesorías/);
    expect(
      await screen.findByText(
        "Es el nombre que ven tus alumnos en WhatsApp y en sus cobros.",
      ),
    ).toBeTruthy();
    await answer(user, "¿Cómo se llama tu negocio?", "Inglés con Mariana");
    await answer(user, "¿Cuánto cobras por clase?", "400");
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "¿Pides anticipo para apartar la clase?",
      }),
    ).toBeTruthy();
    await noDeposit(user);
    await answer(user, "Tu CLABE", CLABE);
    await user.click(
      await screen.findByRole("button", {
        name: "Sí, a nombre de Mariana Lozano",
      }),
    );
    await screen.findByRole("heading", { name: "Revisa y activa" });
    expect(screen.getByText("Clases o asesorías")).toBeTruthy();
    expect(screen.getByText("Precio por clase")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Activar mi cuenta" }));
    await screen.findByRole("heading", { level: 1, name: /Listo|Conecta/ });
    expect(bodies.at(-1)).toMatchObject({ specialty: "Clases o asesorías" });
    expect(localStorage.getItem("en-corto.giro")).toBe("clases");
  });
});
