import { describe, expect, it } from "vitest";
import {
  answerText,
  draftBody,
  EMPTY_FORM,
  FIELD_STEPS,
  fieldError,
  formFromDraft,
  nextStep,
  type SignupForm,
  STEP_SPECS,
  transcript,
} from "./onboardingChat";

const FULL: SignupForm = {
  name: "Mariana Soto",
  clinic: "Nutrición Soto",
  specialty: "",
  price: "700",
  deposit: "",
  clabe: "0321 8000 0118 359719",
  holder: "Mariana Soto Ruiz",
};

describe("el alta como plática", () => {
  it("los pasos van en orden y terminan en el resumen", () => {
    expect(FIELD_STEPS).toEqual([
      "name",
      "clinic",
      "specialty",
      "price",
      "deposit",
      "clabe",
      "holder",
    ]);
    expect(nextStep("name")).toBe("clinic");
    expect(nextStep("holder")).toBe("summary");
    expect(nextStep("summary")).toBe("summary");
    // La CLABE la pide El Banco; solo especialidad y anticipo se saltan.
    expect(STEP_SPECS.clabe.agent).toBe("banco");
    expect(
      FIELD_STEPS.filter((f) => STEP_SPECS[f].skipLabel !== undefined),
    ).toEqual(["specialty", "deposit"]);
  });

  it("valida igual que el formulario", () => {
    expect(fieldError("name", "M")).toBe("Escribe tu nombre.");
    expect(fieldError("name", "Mariana")).toBeNull();
    expect(fieldError("price", "0.5")).toBe(
      "Escribe un precio entre $1 y $100,000.",
    );
    expect(fieldError("price", "550")).toBeNull();
    expect(fieldError("deposit", "")).toBeNull();
    expect(fieldError("deposit", "abc")).toBe(
      "Escribe el anticipo en pesos (o 0).",
    );
    expect(fieldError("deposit", "800", { ...EMPTY_FORM, price: "700" })).toBe(
      "El anticipo no puede ser mayor que la consulta.",
    );
    expect(fieldError("clabe", "123")).toBe("La CLABE tiene 18 dígitos.");
    expect(fieldError("clabe", "032180000118359710")).toBe(
      "Esa CLABE no es válida: revisa los dígitos.",
    );
    expect(fieldError("clabe", "032180000118359719")).toBeNull();
    expect(fieldError("specialty", "x".repeat(41))).toBe("Hasta 40 letras.");
  });

  it("la plática: presentación con el equipo, preguntas y respuestas", () => {
    const lines = transcript("price", FULL);
    expect(lines[0]?.text).toMatch(/^¡Hola! Soy En Corto/);
    expect(lines.some((l) => l.card === "team")).toBe(true);
    expect(lines.filter((l) => l.from === "tu").map((l) => l.text)).toEqual([
      "Mariana Soto",
      "Nutrición Soto",
      "Prefiero no decirlo",
    ]);
    expect(lines.at(-1)?.text).toBe("¿Cuánto cobras por consulta? En pesos.");
    expect(transcript("clinic", FULL).at(-1)?.text).toBe(
      "Mucho gusto, Mariana. ¿Cómo se llama tu consultorio?",
    );
    expect(transcript("summary", FULL).at(-1)?.from).toBe("encorto");
  });

  it("la CLABE nunca se ve completa en la burbuja", () => {
    expect(answerText("clabe", FULL)).toBe("•••• 9719");
    expect(answerText("deposit", FULL)).toBe("No pido anticipo");
    expect(answerText("price", FULL)).toBe("$700");
  });

  it("arma el mismo cuerpo de PUT /signup/draft", () => {
    expect(draftBody(FULL)).toEqual({
      name: "Mariana Soto",
      clinic: "Nutrición Soto",
      priceMinor: 70000,
      depositMinor: 0,
      clabe: "032180000118359719",
      holder: "Mariana Soto Ruiz",
    });
  });

  it("un borrador guardado se retoma sin la CLABE", () => {
    const form = formFromDraft({
      name: "Ana",
      clinic: "Consultorio Ana",
      priceMinor: 55000,
      depositMinor: 20000,
      clabeMasked: "•••• 9719",
      holder: "Ana Ruiz",
    });
    expect(form).toMatchObject({ price: "550", deposit: "200", clabe: "" });
  });
});
