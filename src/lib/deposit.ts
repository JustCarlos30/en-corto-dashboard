// El anticipo para apartar la cita: ninguno, un porcentaje del total o una
// cantidad fija. Lógica pura (alta y perfil la comparten). Copia de la app
// móvil (src/lib/deposit.ts de en-corto-mobile): mismas reglas y mismo texto. El contrato tiene
// dos campos: `depositMinor` (centavos, fijo) y `depositPercent` (0 a 90);
// a lo más uno de los dos es mayor que 0. Con porcentaje, el anticipo de cada
// cobro es ese porcentaje del total, redondeado a pesos. El servidor decide;
// aquí solo se avisa antes de mandar y se enseña el ejemplo.
import { formatMoney, parsePesos, pesosInput } from "./format";

export type DepositMode = "none" | "percent" | "fixed";

export interface DepositChoice {
  /** null: todavía no contesta (solo en el alta). */
  mode: DepositMode | null;
  /** Porcentaje escrito o elegido, «30». */
  percent: string;
  /** Pesos escritos, «150». */
  fixed: string;
}

export const emptyDeposit: DepositChoice = {
  mode: null,
  percent: "",
  fixed: "",
};

/** Los atajos del porcentaje; «Otro» deja escribir de 1 a 90. */
export const PERCENT_CHIPS = [20, 30, 50] as const;
export const PERCENT_MIN = 1;
export const PERCENT_MAX = 90;

export const DEPOSIT_COPY = {
  none: "No, que paguen todo",
  percent: "Un porcentaje",
  fixed: "Una cantidad fija",
  other: "Otro",
  pick: "Elige una opción.",
} as const;

/** Lo que se manda: los dos campos del contrato, a lo más uno mayor que 0. */
export interface DepositValues {
  depositMinor: number;
  depositPercent: number;
}

/** Cambiar de opción borra lo escrito en la otra (nunca viajan las dos). */
export function pickMode(c: DepositChoice, mode: DepositMode): DepositChoice {
  if (c.mode === mode) return c;
  return {
    mode,
    percent: mode === "percent" ? c.percent : "",
    fixed: mode === "fixed" ? c.fixed : "",
  };
}

function parsePercent(input: string): number | null {
  const t = input.replace(/[%\s]/g, "");
  if (!/^\d{1,3}$/.test(t)) return null;
  return Number(t);
}

/**
 * El error del anticipo, o null si está bien. `priceMinor` es el precio ya
 * validado (null si todavía no hay uno válido: entonces no se compara).
 */
export function depositError(
  c: DepositChoice,
  priceMinor: number | null,
): string | null {
  switch (c.mode) {
    case null:
      return DEPOSIT_COPY.pick;
    case "none":
      return null;
    case "percent": {
      const p = parsePercent(c.percent);
      if (p === null || p < PERCENT_MIN || p > PERCENT_MAX)
        return `Elige un porcentaje de ${PERCENT_MIN} a ${PERCENT_MAX}.`;
      return null;
    }
    case "fixed": {
      const m = parsePesos(c.fixed);
      if (m === null || m <= 0) return "Escribe el anticipo en pesos.";
      if (priceMinor !== null && m >= priceMinor)
        return `El anticipo debe ser menor que el precio (${formatMoney(priceMinor)}).`;
      return null;
    }
  }
}

/** Los dos campos del contrato. Llamar solo si `depositError` es null. */
export function depositValues(c: DepositChoice): DepositValues {
  if (c.mode === "percent")
    return {
      depositMinor: 0,
      depositPercent: parsePercent(c.percent) ?? 0,
    };
  if (c.mode === "fixed")
    return { depositMinor: parsePesos(c.fixed) ?? 0, depositPercent: 0 };
  return { depositMinor: 0, depositPercent: 0 };
}

/**
 * El anticipo de un cobro de `totalMinor`, con la regla del servidor: el
 * fijo, o el porcentaje redondeado al peso más cercano (medio peso sube),
 * mínimo $1 y estrictamente menor que el total (si no, no hay anticipo).
 */
export function depositFor(totalMinor: number, d: DepositValues): number {
  if (d.depositPercent > 0) {
    const pesos = Math.max(
      1,
      Math.floor((totalMinor * d.depositPercent) / 100 / 100 + 0.5),
    );
    return pesos * 100 < totalMinor ? pesos * 100 : 0;
  }
  return Math.max(d.depositMinor, 0);
}

/**
 * Lo que se agrega a una línea «Cobrar …» del formulario: los cobros de
 * formulario no toman el anticipo de la cuenta, así que se manda explícito
 * («| anticipo 30%» o «| anticipo 200»). Vacío si no hay, o si el fijo no
 * es menor que el monto del cobro.
 */
export function depositLine(d: DepositValues, amountMinor: number): string {
  if (d.depositPercent > 0) return ` | anticipo ${d.depositPercent}%`;
  if (d.depositMinor > 0 && d.depositMinor < amountMinor)
    return ` | anticipo ${pesosInput(d.depositMinor)}`;
  return "";
}

/** Lo que guarda el perfil → la opción (sin `depositPercent`, cuenta como 0). */
export function choiceFromProfile(p: {
  depositMinor: number;
  depositPercent?: number | null;
}): DepositChoice {
  const pct = p.depositPercent ?? 0;
  if (pct > 0) return { mode: "percent", percent: String(pct), fixed: "" };
  if (p.depositMinor > 0)
    return { mode: "fixed", percent: "", fixed: pesosInput(p.depositMinor) };
  return { mode: "none", percent: "", fixed: "" };
}

/**
 * El ejemplo con el precio que ya escribió: «Tu cliente verá: Anticipo $150 ·
 * Total $500», o «Tu cliente verá solo el total: $500». null si todavía no se
 * puede calcular (sin precio, o el anticipo no es válido).
 */
export function depositExample(
  c: DepositChoice,
  priceMinor: number | null,
  client: string,
): string | null {
  if (priceMinor === null || c.mode === null) return null;
  if (depositError(c, priceMinor)) return null;
  const d = depositFor(priceMinor, depositValues(c));
  if (d <= 0)
    return `Tu ${client} verá solo el total: ${formatMoney(priceMinor)}`;
  return `Tu ${client} verá: Anticipo ${formatMoney(d)} · Total ${formatMoney(priceMinor)}`;
}

/** En una línea, para la revisión y Ajustes: «30 % ($150)», «$200», «Sin anticipo». */
export function depositSummary(
  d: DepositValues,
  priceMinor: number | null,
): string {
  if (d.depositPercent > 0) {
    const ex =
      priceMinor !== null ? ` (${formatMoney(depositFor(priceMinor, d))})` : "";
    return `${d.depositPercent} % del total${ex}`;
  }
  if (d.depositMinor > 0) return `${formatMoney(d.depositMinor)} fijo`;
  return "Sin anticipo";
}

/**
 * El cambio para PATCH /me: solo los campos que cambiaron. Al pasar de uno al
 * otro va también el que se apaga en 0, para que nunca queden los dos. Si el
 * servidor no conoce `depositPercent` (perfil sin el campo) y no se usa, no se
 * manda.
 */
export function depositPatch(
  next: DepositValues,
  prev: { depositMinor: number; depositPercent?: number | null },
): Partial<DepositValues> {
  const out: Partial<DepositValues> = {};
  if (next.depositMinor !== prev.depositMinor)
    out.depositMinor = next.depositMinor;
  if (next.depositPercent !== (prev.depositPercent ?? 0))
    out.depositPercent = next.depositPercent;
  return out;
}

/** Para el cuerpo del alta: los dos campos, a lo más uno mayor que 0. */
export function depositBody(d: DepositValues): DepositValues {
  return d.depositPercent > 0
    ? { depositMinor: 0, depositPercent: d.depositPercent }
    : { depositMinor: d.depositMinor, depositPercent: 0 };
}
