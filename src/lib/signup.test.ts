import { afterEach, describe, expect, it } from "vitest";
import { BANK_PENDING_LINE, bankView } from "./bank";
import { markOnboarding, takeOnboarding } from "./onboarding";
import {
  ALTA_KEY,
  type AltaForm,
  clabeCount,
  clabeSupport,
  draftBody,
  EMPTY_ALTA,
  FIELD_STEPS,
  firstMissing,
  holderOf,
  kindLabel,
  loadAlta,
  mergeDraft,
  nextStep,
  previousStep,
  reviewLabels,
  saveAlta,
  stepCopy,
  stepError,
  yesHolder,
} from "./signup";

const CLABE = "032180000118359719";

const FULL: AltaForm = {
  ...EMPTY_ALTA,
  name: "Mariana Lozano",
  kind: "consultorio",
  clinic: "Nutrición Lozano",
  price: "550",
  deposit: { mode: "none", percent: "", fixed: "" },
  clabe: CLABE,
  holderSelf: true,
};

afterEach(() => localStorage.clear());

describe("el alta, un paso por pantalla", () => {
  it("siete pasos en orden, como la app (el giro después del nombre) y luego la revisión", () => {
    expect(FIELD_STEPS).toEqual([
      "name",
      "kind",
      "clinic",
      "price",
      "deposit",
      "clabe",
      "holder",
    ]);
    expect(previousStep("name")).toBeNull();
    expect(previousStep("deposit")).toBe("price");
    expect(previousStep("clabe")).toBe("deposit");
    expect(nextStep("holder")).toBe("review");
  });

  it("valida con las reglas de siempre (CLABE con dígito de control)", () => {
    expect(stepError("name", { ...FULL, name: "M" })).toBe(
      "Escribe tu nombre.",
    );
    expect(stepError("price", { ...FULL, price: "0.5" })).toBe(
      "Escribe un precio entre $1 y $100,000.",
    );
    expect(stepError("deposit", { ...FULL, deposit: EMPTY_ALTA.deposit })).toBe(
      "Elige una opción.",
    );
    expect(
      stepError("deposit", {
        ...FULL,
        deposit: { mode: "fixed", percent: "", fixed: "550" },
      }),
    ).toBe("El anticipo debe ser menor que el precio ($550).");
    expect(
      stepError("deposit", {
        ...FULL,
        deposit: { mode: "percent", percent: "95", fixed: "" },
      }),
    ).toBe("Elige un porcentaje de 1 a 90.");
    expect(stepError("clabe", { ...FULL, clabe: "032180000118359710" })).toBe(
      "Esa CLABE no es válida: revisa los dígitos.",
    );
    expect(stepError("holder", { ...FULL, holderSelf: null })).toBe(
      "Elige una opción.",
    );
    expect(
      stepError("holder", { ...FULL, holderSelf: false, holder: "" }),
    ).toBe("Escribe el nombre del titular.");
    for (const s of FIELD_STEPS) expect(stepError(s, FULL)).toBeNull();
  });

  it("retoma en el primer paso que falta", () => {
    expect(firstMissing(EMPTY_ALTA)).toBe("name");
    expect(firstMissing({ ...FULL, clabe: "" })).toBe("clabe");
    expect(firstMissing({ ...FULL, deposit: EMPTY_ALTA.deposit })).toBe(
      "deposit",
    );
    expect(firstMissing({ ...FULL, holderSelf: null })).toBe("holder");
    expect(firstMissing(FULL)).toBe("review");
  });

  it("manda el anticipo elegido: nunca los dos mayores que 0", () => {
    const pct = draftBody({
      ...FULL,
      deposit: { mode: "percent", percent: "30", fixed: "" },
    });
    expect(pct).toMatchObject({ depositMinor: 0, depositPercent: 30 });
    const fixed = draftBody({
      ...FULL,
      deposit: { mode: "fixed", percent: "", fixed: "150" },
    });
    expect(fixed).toMatchObject({ depositMinor: 15000, depositPercent: 0 });
  });

  it("sin anticipo manda 0, el giro en specialty y el titular según la respuesta", () => {
    expect(draftBody(FULL)).toEqual({
      name: "Mariana Lozano",
      clinic: "Nutrición Lozano",
      specialty: "Consultorio",
      priceMinor: 55000,
      depositMinor: 0,
      depositPercent: 0,
      clabe: CLABE,
      holder: "Mariana Lozano",
    });
    const other = { ...FULL, holderSelf: false, holder: "Ana Ruiz" };
    expect(holderOf(other)).toBe("Ana Ruiz");
    expect(yesHolder(FULL.name)).toBe("Sí, a nombre de Mariana Lozano");
  });

  it("guarda el avance en el navegador sin la CLABE completa", () => {
    saveAlta(FULL);
    const raw = localStorage.getItem(ALTA_KEY) ?? "";
    expect(raw).not.toContain(CLABE);
    expect(raw).not.toContain("1835971");
    const back = loadAlta();
    expect(back.clabe).toBe("");
    expect(back.clabeMasked).toBe("•••• 9719");
    expect(back.name).toBe("Mariana Lozano");
    expect(back.deposit.mode).toBe("none");
    expect(back.kind).toBe("consultorio");
    expect(firstMissing(back)).toBe("clabe");
  });

  it("si ya había CLABE, el apoyo pide escribirla otra vez", () => {
    expect(clabeSupport("")).toBe(
      "Para que los cobros CoDi lleguen directo a tu cuenta.",
    );
    expect(clabeSupport("•••• 1234")).toBe(
      "Ya teníamos •••• 1234. Escríbela completa otra vez.",
    );
    expect(clabeCount("032 180 000118")).toBe("12 de 18");
  });

  it("un borrador del servidor llena lo que falta", () => {
    const merged = mergeDraft(EMPTY_ALTA, {
      name: "Mariana Lozano",
      clinic: "Nutrición Lozano",
      priceMinor: 55000,
      depositMinor: 0,
      depositPercent: 0,
      clabeMasked: "•••• 9719",
      holder: "Mariana Lozano",
      specialty: "Nutrición",
    });
    expect(merged).toMatchObject({
      kind: "consultorio",
      price: "550",
      holderSelf: true,
      clabeMasked: "•••• 9719",
    });
    expect(firstMissing(merged)).toBe("clabe");
  });
});

describe("estado de la CLABE: una sola frase", () => {
  it("activándose, activa o rechazada", () => {
    for (const s of [
      "por-registrar",
      "registrando",
      "pendiente",
      "pendiente-manual",
    ] as const)
      expect(bankView(s, "otra frase")).toEqual({
        label: "Activándose",
        tone: "warn",
        detail: BANK_PENDING_LINE,
      });
    expect(BANK_PENDING_LINE).toBe(
      "Banxico la activa en hasta 5 días hábiles. Mientras, tus cobros entran a la cuenta de En Corto.",
    );
    expect(bankView("activa").detail).toBeNull();
    expect(bankView("rechazada", "No coincide el titular.").detail).toBe(
      "No coincide el titular.",
    );
  });
});

describe("bienvenida una sola vez por cuenta", () => {
  it("se consume y no vuelve para la misma operadora", () => {
    expect(takeOnboarding("op_1")).toBe(false);
    markOnboarding();
    expect(takeOnboarding("op_1")).toBe(true);
    expect(takeOnboarding("op_1")).toBe(false);
    markOnboarding();
    expect(takeOnboarding("op_1")).toBe(false);
  });
});

describe("el alta habla con las palabras del giro", () => {
  it("sin giro pregunta neutro; con giro, con sus palabras", () => {
    expect(stepCopy("clinic", null).title).toBe("¿Cómo se llama tu negocio?");
    expect(stepCopy("clinic", "consultorio").title).toBe(
      "¿Cómo se llama tu consultorio?",
    );
    expect(stepCopy("price", "consultorio").title).toBe(
      "¿Cuánto cobras por consulta?",
    );
    expect(stepCopy("price", "clases").title).toBe("¿Cuánto cobras por clase?");
    expect(stepCopy("deposit", "domicilio").title).toBe(
      "¿Pides anticipo para apartar el servicio?",
    );
    expect(stepCopy("deposit", null).support).toMatch(
      /^Con anticipo, tu cliente/,
    );
    expect(stepCopy("clinic", "clases").support).toBe(
      "Es el nombre que ven tus alumnos en WhatsApp y en sus cobros.",
    );
  });

  it("el giro es obligatorio y el error del nombre usa su palabra", () => {
    expect(stepError("kind", { ...FULL, kind: null })).toBe(
      "Elige el que más se parezca a tu negocio.",
    );
    expect(stepError("clinic", { ...FULL, clinic: "" })).toBe(
      "Escribe el nombre de tu consultorio.",
    );
    expect(stepError("clinic", { ...FULL, kind: null, clinic: "" })).toBe(
      "Escribe el nombre de tu negocio.",
    );
    expect(firstMissing({ ...FULL, kind: null })).toBe("kind");
  });

  it("la revisión nombra el giro y el precio con su palabra", () => {
    expect(reviewLabels("clases")).toMatchObject({
      kind: "Tipo de negocio",
      clinic: "Negocio",
      price: "Precio por clase",
    });
    expect(kindLabel("estudio")).toBe("Estudio o taller");
    expect(kindLabel(null)).toBe("");
    expect(draftBody({ ...FULL, kind: null })).not.toHaveProperty("specialty");
  });
});
