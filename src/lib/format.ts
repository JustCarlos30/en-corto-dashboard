// Formatos en hora y moneda de México. El dinero llega en centavos enteros.
export const TZ = "America/Mexico_City";

const money = new Intl.NumberFormat("es-MX", {
  style: "currency",
  currency: "MXN",
  maximumFractionDigits: 2,
  minimumFractionDigits: 0,
});

/** «1 pago», «2 pagos»: sin paréntesis en los textos. */
export function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

export function formatMoney(minor: number): string {
  return money.format(minor / 100);
}

/** Pesos escritos por la operadora («550», «550.50») → centavos. */
export function parsePesos(raw: string): number | null {
  const clean = raw.replace(/[$,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  return Math.round(Number(clean) * 100);
}

export function todayMx(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(now);
}

export function shiftDay(day: string, days: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("es-MX", {
    timeZone: TZ,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d);
}

export function formatDate(iso: string): string {
  const d = new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("es-MX", {
    timeZone: TZ,
    weekday: "short",
    day: "numeric",
    month: "short",
  }).format(d);
}

export function formatDateTime(iso: string): string {
  return `${formatDate(iso)} · ${formatTime(iso)}`;
}

/** «en 12 min», «hace 3 min». */
export function relativeMinutes(iso: string, now: number = Date.now()): string {
  const diff = Math.round((new Date(iso).getTime() - now) / 60000);
  if (diff === 0) return "ahora";
  const abs = Math.abs(diff);
  const text =
    abs >= 60 ? `${Math.floor(abs / 60)} h ${abs % 60} min` : `${abs} min`;
  return diff > 0 ? `en ${text}` : `hace ${text}`;
}

/** El teléfono completo solo se muestra donde la API lo entrega (pacientes). */
export function formatPhone(phone: string): string {
  return phone.replace(/^(\d{2})(\d{4})(\d{4})$/, "$1 $2 $3");
}

export function maskedPhone(last4: string): string {
  return `•••• ${last4}`;
}

/** Centavos → lo que se escribe en un cuadro de pesos («150», «150.50»). */
export function pesosInput(minor: number): string {
  return minor % 100 === 0 ? String(minor / 100) : (minor / 100).toFixed(2);
}
