import { describe, expect, it } from "vitest";
import { IMPORT_MAX, normPhone, parseImport, rowProblem } from "./patients";

describe("importar pacientes (mismas reglas que el panel)", () => {
  it("normaliza teléfonos de México", () => {
    expect(normPhone("55 1234 5678")).toBe("5512345678");
    expect(normPhone("+52 1 55 1234 5678")).toBe("5512345678");
    expect(normPhone("348-133-2885")).toBe("3481332885");
    expect(normPhone("12345")).toBeNull();
  });

  it("lee nombre y teléfono en cualquier orden, por línea o punto y coma", () => {
    const rows = parseImport(
      "Ana López, 55 1234 5678\n348-133-2885 Luis Peña; Marta\t5523456781",
    );
    expect(rows).toEqual([
      { alias: "Ana López", phone: "5512345678", consent: false },
      { alias: "Luis Peña", phone: "3481332885", consent: false },
      { alias: "Marta", phone: "5523456781", consent: false },
    ]);
  });

  it("marca las filas por corregir", () => {
    const [noPhone, noName] = parseImport("Solo Nombre\n55 1234 5678");
    expect(noPhone && rowProblem(noPhone)).toBe("Teléfono de 10 dígitos");
    expect(noName && rowProblem(noName)).toBe("Falta el nombre");
  });

  it("corta en 200 filas", () => {
    const text = Array.from(
      { length: 250 },
      (_, i) => `P${i} 55${String(i).padStart(8, "0")}`,
    ).join("\n");
    expect(parseImport(text)).toHaveLength(IMPORT_MAX);
  });
});
