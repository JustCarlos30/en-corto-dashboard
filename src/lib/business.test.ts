import { afterEach, describe, expect, it } from "vitest";
import {
  BUSINESS_KEY,
  BUSINESS_OPTIONS,
  businessOption,
  firstVisit,
  isBusinessKind,
  kindFromSpecialty,
  loadBusinessKind,
  placeNoun,
  resolveBusinessKind,
  saveBusinessKind,
  theVisit,
  vocab,
} from "./business";

afterEach(() => localStorage.clear());

// Mismas pruebas que src/lib/business.test.ts de la app móvil.
describe("giro del negocio", () => {
  it("cada opción cabe en `specialty` (40) y se lee de vuelta", () => {
    for (const o of BUSINESS_OPTIONS) {
      expect(o.specialty.length).toBeLessThanOrEqual(40);
      expect(kindFromSpecialty(o.specialty)).toBe(o.kind);
      expect(businessOption(o.kind)).toBe(o);
      expect(isBusinessKind(o.kind)).toBe(true);
    }
    expect(isBusinessKind("tienda")).toBe(false);
  });

  it("las especialidades de salud de antes cuentan como consultorio", () => {
    expect(kindFromSpecialty("Nutrición")).toBe("consultorio");
    expect(kindFromSpecialty("psicología clínica")).toBe("consultorio");
    expect(kindFromSpecialty("Odontopediatría")).toBe("consultorio");
    expect(kindFromSpecialty("Barbería")).toBeNull();
    expect(kindFromSpecialty("")).toBeNull();
    expect(kindFromSpecialty(undefined)).toBeNull();
  });

  it("las palabras siguen al giro; sin giro, neutras", () => {
    expect(vocab("consultorio")).toMatchObject({
      client: "paciente",
      visit: "consulta",
      place: "tu consultorio",
    });
    expect(vocab("clases")).toMatchObject({ client: "alumno", visit: "clase" });
    expect(vocab("domicilio")).toMatchObject({
      client: "cliente",
      visit: "servicio",
    });
    expect(vocab(null)).toMatchObject({
      client: "cliente",
      visit: "cita",
      place: "tu negocio",
      placeQuestion: "¿Cómo se llama tu negocio?",
    });
  });
});

describe("solo en la web", () => {
  it("frases con género", () => {
    expect(placeNoun(vocab("consultorio"))).toBe("consultorio");
    expect(placeNoun(vocab(null))).toBe("negocio");
    expect(theVisit(vocab("consultorio"))).toBe("la consulta");
    expect(theVisit(vocab("domicilio"))).toBe("el servicio");
    expect(firstVisit(vocab("clases"))).toBe("tu primera clase");
    expect(firstVisit(vocab("domicilio"))).toBe("tu primer servicio");
  });

  it("el perfil manda; si no es uno de los nuestros, lo del navegador", () => {
    expect(loadBusinessKind()).toBeNull();
    saveBusinessKind("estudio");
    expect(localStorage.getItem(BUSINESS_KEY)).toBe("estudio");
    expect(loadBusinessKind()).toBe("estudio");
    expect(resolveBusinessKind("Clases o asesorías")).toBe("clases");
    expect(resolveBusinessKind("Nutrición")).toBe("consultorio");
    expect(resolveBusinessKind("Panadería")).toBe("estudio");
    expect(resolveBusinessKind(undefined, null)).toBeNull();
    localStorage.setItem(BUSINESS_KEY, "tienda");
    expect(loadBusinessKind()).toBeNull();
  });
});
