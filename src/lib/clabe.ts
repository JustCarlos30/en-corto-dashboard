// Validación de CLABE (18 dígitos): banco (3) + plaza (3) + cuenta (11) + dígito
// verificador. El verificador usa los pesos 3, 7, 1 sobre los primeros 17 dígitos.
// Es solo ayuda para la operadora: el backend vuelve a validar al guardar.

const WEIGHTS = [3, 7, 1] as const;

export type ClabeCheck =
  | { ok: true; clabe: string }
  | { ok: false; reason: "formato" | "verificador" };

/** Quita espacios y guiones que suelen venir al copiar de la app del banco. */
export function cleanClabe(raw: string): string {
  return raw.replace(/[\s-]/g, "");
}

export function clabeCheckDigit(first17: string): number {
  let sum = 0;
  for (let i = 0; i < 17; i++) {
    const digit = Number(first17[i]);
    sum += (digit * (WEIGHTS[i % 3] ?? 1)) % 10;
  }
  return (10 - (sum % 10)) % 10;
}

export function checkClabe(raw: string): ClabeCheck {
  const clabe = cleanClabe(raw);
  if (!/^\d{18}$/.test(clabe)) return { ok: false, reason: "formato" };
  if (clabeCheckDigit(clabe.slice(0, 17)) !== Number(clabe[17])) {
    return { ok: false, reason: "verificador" };
  }
  return { ok: true, clabe };
}

export function clabeError(raw: string): string | null {
  const result = checkClabe(raw);
  if (result.ok) return null;
  return result.reason === "formato"
    ? "La CLABE tiene 18 dígitos."
    : "Esa CLABE no es válida: revisa los dígitos.";
}
