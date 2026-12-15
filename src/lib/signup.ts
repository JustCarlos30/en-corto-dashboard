// El alta, un paso por pantalla: nombre, consultorio, precio, anticipo, CLABE
// y titular, y al final «Revisa y activa». Por dentro es el mismo alta de siempre:
// PUT /signup/draft → POST /signup/confirm. Aquí vive la lógica pura y el
// texto; la pantalla está en src/onboarding/Alta.tsx. Mismo texto y orden que
// la app móvil.
import type { SignupDraft, SignupInput } from "../api/types";
import { clabeError, cleanClabe } from "./clabe";
import {
  choiceFromProfile,
  type DepositChoice,
  type DepositMode,
  depositBody,
  depositError,
  depositSummary,
  depositValues,
  emptyDeposit,
} from "./deposit";
import { parsePesos } from "./format";

export type FieldStep =
  | "name"
  | "clinic"
  | "price"
  | "deposit"
  | "clabe"
  | "holder";
export type AltaStep = FieldStep | "review";

export const FIELD_STEPS: readonly FieldStep[] = [
  "name",
  "clinic",
  "price",
  "deposit",
  "clabe",
  "holder",
];

export interface AltaForm {
  name: string;
  clinic: string;
  price: string;
  /** El anticipo (mode null: todavía no contesta). */
  deposit: DepositChoice;
  /** Solo en memoria: nunca se guarda en el navegador. */
  clabe: string;
  /** true = a su nombre; false = de otra persona; null = no ha contestado. */
  holderSelf: boolean | null;
  /** El titular cuando la cuenta es de otra persona. */
  holder: string;
  /** «•••• 1234» de una CLABE que ya teníamos (borrador o avance guardado). */
  clabeMasked: string;
}

export const EMPTY_ALTA: AltaForm = {
  name: "",
  clinic: "",
  price: "",
  deposit: emptyDeposit,
  clabe: "",
  holderSelf: null,
  holder: "",
  clabeMasked: "",
};

/** El texto de cada pantalla. */
export const ALTA_COPY = {
  back: "Atrás",
  exit: "Salir",
  exitPrompt: "¿Salir del alta? Guardamos lo que llevas.",
  exitConfirm: "Salir",
  exitCancel: "Seguir",
  next: "Continuar",
  name: {
    title: "¿Cómo te llamas?",
    placeholder: "Mariana Lozano",
    support: "Son 6 pasos. Ten a la mano tu CLABE.",
  },
  clinic: {
    title: "¿Cómo se llama tu consultorio?",
    placeholder: "Nutrición Lozano",
  },
  price: {
    title: "¿Cuánto cobras por consulta?",
    support: "Es el monto de cada cobro CoDi; lo cambias cuando quieras.",
  },
  deposit: {
    title: "¿Pides anticipo para apartar la consulta?",
    support:
      "Con anticipo, tu paciente aparta su consulta pagando solo una parte; el resto lo cobras después. Lo cambias cuando quieras.",
  },
  clabe: {
    title: "Tu CLABE",
    placeholder: "18 dígitos",
    support: "Ahí te llega lo que cobras.",
  },
  holder: {
    title: "¿La cuenta está a tu nombre?",
    no: "No, es de otra persona",
    otherLabel: "Nombre del titular, como aparece en el banco",
  },
  review: {
    title: "Revisa y activa",
    change: "Cambiar",
    activate: "Activar mi cuenta",
    activating: "Activando…",
    note: "Nada se cobra sin tu aprobación.",
  },
} as const;

export function yesHolder(name: string): string {
  return `Sí, a nombre de ${name.trim()}`;
}

/** Apoyo del paso de la CLABE: cambia si ya teníamos una guardada. */
export function clabeSupport(clabeMasked: string): string {
  const last4 = clabeMasked.replace(/\D/g, "").slice(-4);
  return last4
    ? `Ya teníamos •••• ${last4}. Escríbela completa otra vez.`
    : ALTA_COPY.clabe.support;
}

/** «Mariana Lozano» → «Mariana». */
export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? "";
}

/** «12 de 18»: los dígitos escritos de la CLABE. */
export function clabeCount(raw: string): string {
  return `${raw.replace(/\D/g, "").length} de 18`;
}

/** El titular que se manda: su nombre si la cuenta es suya. */
export function holderOf(form: AltaForm): string {
  return (form.holderSelf ? form.name : form.holder).trim();
}

/** El error de un paso con las reglas de siempre (null = bien). */
export function stepError(step: FieldStep, form: AltaForm): string | null {
  switch (step) {
    case "name":
      return form.name.trim().length < 2 ? "Escribe tu nombre." : null;
    case "clinic":
      return form.clinic.trim().length < 2
        ? "Escribe el nombre del consultorio."
        : null;
    case "price": {
      const price = parsePesos(form.price);
      return price === null || price < 100 || price > 10_000_000
        ? "Escribe un precio entre $1 y $100,000."
        : null;
    }
    case "deposit": {
      const price = parsePesos(form.price);
      return depositError(
        form.deposit,
        stepError("price", form) ? null : price,
      );
    }
    case "clabe":
      return clabeError(form.clabe);
    case "holder":
      if (form.holderSelf === null) return "Elige una opción.";
      return holderOf(form).length < 2
        ? "Escribe el nombre del titular."
        : null;
  }
}

/** Donde se retoma: el primer paso que falta; si no falta nada, la revisión. */
export function firstMissing(form: AltaForm): AltaStep {
  return FIELD_STEPS.find((s) => stepError(s, form) !== null) ?? "review";
}

export function stepNumber(step: FieldStep): number {
  return FIELD_STEPS.indexOf(step) + 1;
}

export function previousStep(step: FieldStep): FieldStep | null {
  return FIELD_STEPS[FIELD_STEPS.indexOf(step) - 1] ?? null;
}

export function nextStep(step: FieldStep): AltaStep {
  return FIELD_STEPS[FIELD_STEPS.indexOf(step) + 1] ?? "review";
}

/** «•••• 7198» de lo que escribió. */
export function maskClabe(raw: string): string {
  return `•••• ${cleanClabe(raw).slice(-4)}`;
}

/** Lo que eligió de anticipo, en los dos campos del contrato (0 si no es válido). */
export function depositOf(form: AltaForm) {
  return stepError("deposit", form) === null
    ? depositValues(form.deposit)
    : { depositMinor: 0, depositPercent: 0 };
}

/** El anticipo en una línea para la revisión: «30 % del total ($150)». */
export function depositReview(form: AltaForm): string {
  return depositSummary(depositOf(form), parsePesos(form.price));
}

/** El cuerpo de PUT /signup/draft: a lo más uno de los anticipos > 0. */
export function draftBody(form: AltaForm): SignupInput {
  return {
    name: form.name.trim(),
    clinic: form.clinic.trim(),
    priceMinor: parsePesos(form.price) ?? 0,
    ...depositBody(depositOf(form)),
    clabe: cleanClabe(form.clabe),
    holder: holderOf(form),
  };
}

/** Un borrador del servidor llena lo que falte (la CLABE viene enmascarada). */
export function mergeDraft(form: AltaForm, draft: SignupDraft): AltaForm {
  const name = form.name || draft.name;
  const holderSelf =
    form.holderSelf ??
    (draft.holder ? draft.holder.trim() === name.trim() : null);
  return {
    ...form,
    name,
    clinic: form.clinic || draft.clinic,
    price: form.price || String(draft.priceMinor / 100),
    // Un borrador del servidor ya contestó el anticipo (lo manda al activar).
    deposit: form.deposit.mode ? form.deposit : choiceFromProfile(draft),
    holderSelf,
    holder: form.holder || (holderSelf ? "" : draft.holder),
    clabeMasked: form.clabeMasked || draft.clabeMasked,
  };
}

// ---------- Avance guardado en este navegador (todo menos la CLABE completa)

export const ALTA_KEY = "encorto.alta";

type Saved = Omit<AltaForm, "clabe">;

export function saveAlta(form: AltaForm): void {
  const saved: Saved = {
    name: form.name,
    clinic: form.clinic,
    price: form.price,
    deposit: form.deposit,
    holderSelf: form.holderSelf,
    holder: form.holder,
    clabeMasked:
      stepError("clabe", form) === null
        ? maskClabe(form.clabe)
        : form.clabeMasked,
  };
  try {
    localStorage.setItem(ALTA_KEY, JSON.stringify(saved));
  } catch {
    // sin almacenamiento: el avance vive solo en esta pestaña
  }
}

const str = (v: unknown): string => (typeof v === "string" ? v : "");

const MODES: readonly DepositMode[] = ["none", "percent", "fixed"];

function loadDeposit(raw: unknown): DepositChoice {
  if (!raw || typeof raw !== "object") return emptyDeposit;
  const r = raw as Record<string, unknown>;
  const mode = MODES.includes(r.mode as DepositMode)
    ? (r.mode as DepositMode)
    : null;
  return { mode, percent: str(r.percent), fixed: str(r.fixed) };
}

export function loadAlta(): AltaForm {
  try {
    const raw = JSON.parse(localStorage.getItem(ALTA_KEY) ?? "null");
    if (!raw || typeof raw !== "object") return EMPTY_ALTA;
    const holderSelf =
      typeof raw.holderSelf === "boolean" ? raw.holderSelf : null;
    return {
      ...EMPTY_ALTA,
      name: str(raw.name),
      clinic: str(raw.clinic),
      price: str(raw.price),
      deposit: loadDeposit(raw.deposit),
      holderSelf,
      holder: str(raw.holder),
      clabeMasked: /^•••• \d{4}$/.test(str(raw.clabeMasked))
        ? str(raw.clabeMasked)
        : "",
    };
  } catch {
    return EMPTY_ALTA;
  }
}

export function clearAlta(): void {
  try {
    localStorage.removeItem(ALTA_KEY);
  } catch {
    // nada que borrar
  }
}
