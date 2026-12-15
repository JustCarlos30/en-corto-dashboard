// El alta como plática con tu equipo: En Corto se presenta, explica qué hace y
// pide los datos del consultorio uno por uno; El Banco pide la CLABE. Por
// dentro es el mismo alta de siempre: las mismas reglas que el formulario
// (src/auth/Signup.tsx, que sigue disponible) y el mismo
// PUT /signup/draft → POST /signup/confirm. Aquí solo vive la lógica pura.
// Mismos pasos y frases que la app móvil (src/lib/onboarding-chat.ts).
import type { SignupDraft, SignupInput } from "../api/types";
import type { AgentId } from "./agents";
import { clabeError, cleanClabe } from "./clabe";
import { parsePesos } from "./format";

export interface SignupForm {
  name: string;
  clinic: string;
  specialty: string;
  price: string;
  deposit: string;
  clabe: string;
  holder: string;
}

export const EMPTY_FORM: SignupForm = {
  name: "",
  clinic: "",
  specialty: "",
  price: "",
  deposit: "",
  clabe: "",
  holder: "",
};

export type FieldStep = keyof SignupForm;
export type ChatStep = FieldStep | "summary";

export const FIELD_STEPS: readonly FieldStep[] = [
  "name",
  "clinic",
  "specialty",
  "price",
  "deposit",
  "clabe",
  "holder",
];

export interface StepSpec {
  agent: AgentId;
  /** Etiqueta del campo (para lectores de pantalla). */
  label: string;
  placeholder: string;
  /** Se puede saltar (queda vacío). */
  skipLabel?: string;
  inputMode?: "text" | "decimal" | "numeric";
  maxLength: number;
  autoComplete?: string;
}

export const STEP_SPECS: Record<FieldStep, StepSpec> = {
  name: {
    agent: "encorto",
    label: "Tu nombre",
    placeholder: "Tu nombre, ej. Mariana Lozano",
    autoComplete: "name",
    maxLength: 60,
  },
  clinic: {
    agent: "encorto",
    label: "Consultorio",
    placeholder: "Ej. Nutrición Lozano",
    maxLength: 60,
  },
  specialty: {
    agent: "quien",
    label: "Especialidad",
    placeholder: "Ej. Nutrición",
    skipLabel: "Prefiero no decirlo",
    maxLength: 40,
  },
  price: {
    agent: "encorto",
    label: "Precio de la consulta (pesos)",
    placeholder: "Ej. 550",
    inputMode: "decimal",
    maxLength: 12,
  },
  deposit: {
    agent: "encorto",
    label: "Anticipo (pesos)",
    placeholder: "Ej. 200",
    inputMode: "decimal",
    skipLabel: "No pido anticipo",
    maxLength: 12,
  },
  clabe: {
    agent: "banco",
    label: "CLABE (18 dígitos)",
    placeholder: "18 dígitos",
    inputMode: "numeric",
    autoComplete: "off",
    maxLength: 22,
  },
  holder: {
    agent: "banco",
    label: "Titular de la cuenta",
    placeholder: "Como aparece en el banco",
    maxLength: 80,
  },
};

export interface Line {
  key: string;
  /** Un agente, o «tú» (la profesional). */
  from: AgentId | "tu";
  text: string;
  /** Se pinta como tarjeta con los seis personajes. */
  card?: "team";
}

/** «Mariana Lozano» → «Mariana». */
export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? "";
}

/**
 * El error de un campo con las mismas reglas del formulario de alta. El
 * anticipo se compara con el precio que ya dio. null si está bien.
 */
export function fieldError(
  field: FieldStep,
  value: string,
  form: SignupForm = EMPTY_FORM,
): string | null {
  const v = value.trim();
  switch (field) {
    case "name":
      return v.length < 2 ? "Escribe tu nombre." : null;
    case "clinic":
      return v.length < 2 ? "Escribe el nombre del consultorio." : null;
    case "specialty":
      return v.length > 40 ? "Hasta 40 letras." : null;
    case "price": {
      const price = parsePesos(v);
      return price === null || price < 100 || price > 10_000_000
        ? "Escribe un precio entre $1 y $100,000."
        : null;
    }
    case "deposit": {
      const deposit = parsePesos(v || "0");
      if (deposit === null) return "Escribe el anticipo en pesos (o 0).";
      const price = parsePesos(form.price);
      if (price !== null && deposit > price)
        return "El anticipo no puede ser mayor que la consulta.";
      return null;
    }
    case "clabe":
      return clabeError(v);
    case "holder":
      return v.length < 2 ? "Escribe el nombre del titular." : null;
  }
}

/** La pregunta de cada paso, con lo que ya dijo. */
export function question(field: FieldStep, form: SignupForm): string {
  switch (field) {
    case "name":
      return "Para empezar, armemos tu cuenta. ¿Cómo te llamas?";
    case "clinic":
      return `Mucho gusto, ${firstName(form.name)}. ¿Cómo se llama tu consultorio?`;
    case "specialty":
      return "¿Cuál es tu especialidad? Me ayuda a entender de qué hablan tus pacientes. Si prefieres, sáltalo.";
    case "price":
      return "¿Cuánto cobras por consulta? En pesos.";
    case "deposit":
      return "¿Pides anticipo para apartar la cita? Escribe cuánto, o sáltalo si no.";
    case "clabe":
      return "Ahora tu cuenta para cobrar con CoDi. ¿Cuál es tu CLABE? Son 18 dígitos; reviso el dígito de control antes de guardar.";
    case "holder":
      return "¿A nombre de quién está la cuenta? Como aparece en el banco.";
  }
}

/** Lo que ella contestó, como se ve en su burbuja (la CLABE, enmascarada). */
export function answerText(field: FieldStep, form: SignupForm): string {
  const v = form[field].trim();
  if (field === "specialty" && !v) return "Prefiero no decirlo";
  if (field === "deposit" && (!v || parsePesos(v) === 0))
    return "No pido anticipo";
  if (field === "price" || field === "deposit")
    return `$${v.replace(/^\$/, "")}`;
  if (field === "clabe") return `•••• ${cleanClabe(v).slice(-4)}`;
  return v;
}

export function nextStep(step: ChatStep): ChatStep {
  if (step === "summary") return "summary";
  const i = FIELD_STEPS.indexOf(step);
  return FIELD_STEPS[i + 1] ?? "summary";
}

export const INTRO: readonly Line[] = [
  {
    key: "intro-1",
    from: "encorto",
    text: "¡Hola! Soy En Corto. Con mi equipo te ayudo a cobrar tus consultas con CoDi y a que tus pacientes lleguen y paguen a tiempo.",
  },
  {
    key: "intro-2",
    from: "encorto",
    text: "Te proponemos cosas —cobros, recordatorios, cambios de cita— y nada se hace hasta que tú lo apruebas. Cuando el banco confirma un pago, te aviso: «¡Ya cayó!».",
  },
  {
    key: "intro-team",
    from: "encorto",
    text: "Este es tu equipo:",
    card: "team",
  },
  {
    key: "intro-3",
    from: "encorto",
    text: "Tus pacientes no instalan nada: a ellos les escribimos por WhatsApp. Tú lo ves todo aquí, en este chat.",
  },
];

/**
 * La plática hasta el paso actual: la presentación y, por cada campo ya
 * contestado, la pregunta y su respuesta. Al final, la pregunta del paso actual.
 */
export function transcript(step: ChatStep, form: SignupForm): Line[] {
  const out: Line[] = [...INTRO];
  const upto =
    step === "summary" ? FIELD_STEPS.length : FIELD_STEPS.indexOf(step);
  for (let i = 0; i < upto; i++) {
    const f = FIELD_STEPS[i] as FieldStep;
    out.push({
      key: `q-${f}`,
      from: STEP_SPECS[f].agent,
      text: question(f, form),
    });
    out.push({ key: `a-${f}`, from: "tu", text: answerText(f, form) });
  }
  if (step === "summary")
    out.push({
      key: "q-summary",
      from: "encorto",
      text: "¡Listo! Revisa que todo esté bien. Al confirmar se activa tu cuenta y El Banco registra tu CLABE.",
    });
  else
    out.push({
      key: `q-${step}`,
      from: STEP_SPECS[step].agent,
      text: question(step, form),
    });
  return out;
}

/** El cuerpo de PUT /signup/draft (el mismo que arma el formulario). */
export function draftBody(form: SignupForm): SignupInput {
  return {
    name: form.name.trim(),
    clinic: form.clinic.trim(),
    ...(form.specialty.trim() ? { specialty: form.specialty.trim() } : {}),
    priceMinor: parsePesos(form.price) ?? 0,
    depositMinor: parsePesos(form.deposit || "0") ?? 0,
    clabe: cleanClabe(form.clabe),
    holder: form.holder.trim(),
  };
}

/**
 * Un borrador guardado antes: se rellena lo que trae. La CLABE no regresa
 * completa (viene enmascarada), así que hay que volver a escribirla.
 */
export function formFromDraft(draft: SignupDraft): SignupForm {
  return {
    name: draft.name,
    clinic: draft.clinic,
    specialty: draft.specialty ?? "",
    price: String(draft.priceMinor / 100),
    deposit: draft.depositMinor > 0 ? String(draft.depositMinor / 100) : "",
    clabe: "",
    holder: draft.holder,
  };
}
