// Qué tipo de negocio es: cambia las palabras de la web (paciente o cliente,
// consulta, cita o servicio). Es copia de src/lib/business.ts de la app móvil:
// mismas opciones, mismas palabras y misma llave. La API no tiene un campo para
// el giro: se manda en `specialty` (texto libre de hasta 40, opcional en el alta
// y en el perfil), que es el campo existente más cercano, y también se guarda en
// este navegador. Sin giro conocido, las palabras neutras (cliente, cita, tu
// negocio).
export type BusinessKind =
  | "consultorio"
  | "estudio"
  | "clases"
  | "domicilio"
  | "otro";

export interface BusinessOption {
  kind: BusinessKind;
  /** Lo que se ve en el botón. */
  label: string;
  /** Ejemplos, en una línea. */
  examples: string;
  /** Lo que se guarda en `specialty`. */
  specialty: string;
}

export const BUSINESS_OPTIONS: readonly BusinessOption[] = [
  {
    kind: "consultorio",
    label: "Consultorio",
    examples: "Psicología, nutrición, dental, fisioterapia",
    specialty: "Consultorio",
  },
  {
    kind: "estudio",
    label: "Estudio o taller",
    examples: "Uñas, barbería, tatuajes, fotografía",
    specialty: "Estudio o taller",
  },
  {
    kind: "clases",
    label: "Clases o asesorías",
    examples: "Idiomas, regularización, música, coaching",
    specialty: "Clases o asesorías",
  },
  {
    kind: "domicilio",
    label: "Servicios a domicilio",
    examples: "Limpieza, plomería, cuidado, entrenamiento",
    specialty: "Servicios a domicilio",
  },
  {
    kind: "otro",
    label: "Otro",
    examples: "Cualquier negocio que agenda y cobra por cita",
    specialty: "Otro negocio",
  },
];

export const BUSINESS_KEY = "en-corto.giro";

export interface Vocab {
  /** «paciente» / «cliente» / «alumno». */
  client: string;
  clients: string;
  /** «Pacientes» (título). */
  Clients: string;
  /** «consulta» / «cita» / «clase» / «servicio». */
  visit: string;
  /** «tu consultorio» / «tu negocio». */
  place: string;
  /** Para el nombre en el alta: «¿Cómo se llama tu consultorio?». */
  placeQuestion: string;
  placeExample: string;
}

export const NEUTRAL: Vocab = {
  client: "cliente",
  clients: "clientes",
  Clients: "Clientes",
  visit: "cita",
  place: "tu negocio",
  placeQuestion: "¿Cómo se llama tu negocio?",
  placeExample: "Estudio Lozano",
};

const VOCAB: Record<BusinessKind, Vocab> = {
  consultorio: {
    client: "paciente",
    clients: "pacientes",
    Clients: "Pacientes",
    visit: "consulta",
    place: "tu consultorio",
    placeQuestion: "¿Cómo se llama tu consultorio?",
    placeExample: "Nutrición Lozano",
  },
  estudio: { ...NEUTRAL, placeQuestion: "¿Cómo se llama tu estudio?" },
  clases: {
    ...NEUTRAL,
    client: "alumno",
    clients: "alumnos",
    Clients: "Alumnos",
    visit: "clase",
    placeExample: "Inglés con Mariana",
  },
  domicilio: { ...NEUTRAL, visit: "servicio", placeExample: "Limpieza Lozano" },
  otro: NEUTRAL,
};

/** Las palabras del negocio; sin giro conocido, las neutras. */
export function vocab(kind: BusinessKind | null | undefined): Vocab {
  return kind ? VOCAB[kind] : NEUTRAL;
}

export function isBusinessKind(v: unknown): v is BusinessKind {
  return BUSINESS_OPTIONS.some((o) => o.kind === v);
}

/** El giro a partir de `specialty` (si es uno de los nuestros). */
export function kindFromSpecialty(
  specialty: string | null | undefined,
): BusinessKind | null {
  const t = specialty
    ?.trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
  if (!t) return null;
  const exact = BUSINESS_OPTIONS.find(
    (o) => o.specialty.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "") === t,
  );
  if (exact) return exact.kind;
  // Especialidades de salud que ya escribían las cuentas de antes.
  if (HEALTH.test(t)) return "consultorio";
  return null;
}

const HEALTH =
  /(consult|psico|terap|nutri|dent|odont|fisio|medic|doctor|derma|pediat|ginec|optom|quiropr|podolog|salud)/;

export function businessOption(kind: BusinessKind): BusinessOption {
  return BUSINESS_OPTIONS.find((o) => o.kind === kind) as BusinessOption;
}

/** «Paciente» → con mayúscula. */
export function cap(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

// ---------- Solo en la web: frases con género y el giro en este navegador

/** «consultorio» / «negocio» (sin «tu»). */
export function placeNoun(v: Pick<Vocab, "place">): string {
  return v.place.replace(/^tu /, "");
}

/** «la consulta», «la cita», «el servicio». */
export function theVisit(v: Pick<Vocab, "visit">): string {
  return `${v.visit === "servicio" ? "el" : "la"} ${v.visit}`;
}

/** «tu primera consulta», «tu primer servicio». */
export function firstVisit(v: Pick<Vocab, "visit">): string {
  return `${v.visit === "servicio" ? "tu primer" : "tu primera"} ${v.visit}`;
}

/** El giro guardado en este navegador (null si no hay o no es uno de los nuestros). */
export function loadBusinessKind(): BusinessKind | null {
  try {
    const saved = localStorage.getItem(BUSINESS_KEY);
    return isBusinessKind(saved) ? saved : null;
  } catch {
    return null;
  }
}

export function saveBusinessKind(kind: BusinessKind): void {
  try {
    localStorage.setItem(BUSINESS_KEY, kind);
  } catch {
    // sin almacenamiento: se lee de `specialty` del perfil
  }
}

/**
 * El giro de la cuenta: primero lo que dice el perfil (`specialty` de GET /me,
 * que se cambia en Ajustes y viaja entre la app y la web); si no es uno de los
 * nuestros, lo que se eligió en el alta en este navegador.
 */
export function resolveBusinessKind(
  specialty: string | null | undefined,
  saved: BusinessKind | null = loadBusinessKind(),
): BusinessKind | null {
  return kindFromSpecialty(specialty) ?? saved;
}
