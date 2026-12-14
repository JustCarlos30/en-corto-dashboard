// Mismas reglas que el importador del panel (/panel): una línea por paciente,
// nombre y teléfono en cualquier orden, hasta 200 por lote, nombre de 80.
export const IMPORT_MAX = 200;
export const ALIAS_MAX = 80;

export interface ImportRow {
  alias: string;
  phone: string;
  consent: boolean;
}

/** 10 dígitos de México; quita +52 / 521 como el servidor. */
export function normPhone(raw: string): string | null {
  const digits = String(raw)
    .replace(/\D/g, "")
    .replace(/^52(1)?(?=\d{10}$)/, "");
  return /^\d{10}$/.test(digits) ? digits : null;
}

export function parseImport(text: string): ImportRow[] {
  return text
    .split(/\r?\n|;/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const match = line.match(/\+?\d[\d\s().-]{8,}\d/);
      const phone = match ? normPhone(match[0]) : null;
      const alias = (match ? line.replace(match[0], " ") : line)
        .replace(/[,|\t]+/g, " ")
        .replace(/\s+/g, " ")
        .replace(/^[\s-]+|[\s-]+$/g, "")
        .slice(0, ALIAS_MAX);
      return { alias, phone: phone ?? (match ? match[0] : ""), consent: false };
    })
    .filter((row) => row.alias || row.phone)
    .slice(0, IMPORT_MAX);
}

export function rowProblem(row: ImportRow): string | null {
  if (!row.alias.trim()) return "Falta el nombre";
  if (!normPhone(row.phone)) return "Teléfono de 10 dígitos";
  return null;
}
