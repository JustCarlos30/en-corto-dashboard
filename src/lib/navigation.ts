// Mapa del dashboard. La casa es el chat con tu equipo; el riel lleva los
// mismos lugares que la app móvil (Chat · Feed · Finanzas · Más) más los que en
// una pantalla grande caben a la vista (Agenda, Conectores, Apariencia). Lo
// demás vive en «Más» y se puede pedir en el chat. Datos puros: las pruebas
// revisan que cada destino exista como ruta.
import type { IconName } from "../components/Icon";
import { cap, NEUTRAL, type Vocab } from "./business";

export interface NavItem {
  to: string;
  label: string;
  icon: IconName;
  /** En el teléfono la barra de abajo solo lleva estos (lo demás, en «Más»). */
  phone?: boolean;
  end?: boolean;
}

export const RAIL: readonly NavItem[] = [
  { to: "/", label: "Chat", icon: "chat", phone: true, end: true },
  { to: "/agenda", label: "Agenda", icon: "agenda" },
  { to: "/feed", label: "Feed", icon: "feed", phone: true },
  { to: "/finanzas", label: "Finanzas", icon: "finanzas", phone: true },
  { to: "/conectores", label: "Conectores", icon: "conectores" },
  { to: "/apariencia", label: "Apariencia", icon: "apariencia" },
  { to: "/mas", label: "Más", icon: "mas", phone: true },
];

export interface MenuItem {
  to: string;
  label: string;
  help: string;
  icon: IconName;
}

export interface MenuSection {
  title: string;
  items: MenuItem[];
}

/** «Más». «Pacientes» cambia según el giro del negocio (como en la app). */
export function moreMenu(
  v: Pick<Vocab, "Clients" | "clients"> = NEUTRAL,
): MenuSection[] {
  return [
    {
      title: "Tu día",
      items: [
        {
          to: "/planes",
          label: "Por aprobar",
          help: "Lo que tu equipo propone y espera tu sí.",
          icon: "aprobar",
        },
        {
          to: "/agenda",
          label: "Agenda",
          help: "Tus citas día por día, con su cobro.",
          icon: "agenda",
        },
        {
          to: "/nuevo",
          label: "Nuevo",
          help: "Cobro, cita, recordatorio o mensaje en un formulario.",
          icon: "nuevo",
        },
        {
          to: "/pacientes",
          label: v.Clients,
          help: `Busca a tus ${v.clients}, revisa su historial o agrega uno.`,
          icon: "pacientes",
        },
        {
          to: "/cobros",
          label: "Cobros",
          help: "Cada cobro con su estado, por fechas.",
          icon: "cobros",
        },
        {
          to: "/pagos",
          label: "Pagos",
          help: "Solo lo que el banco confirmó, con su CEP.",
          icon: "finanzas",
        },
        {
          to: "/avisos",
          label: "Avisos",
          help: `Lo que tus ${v.clients} hacen en WhatsApp.`,
          icon: "avisos",
        },
      ],
    },
    {
      title: "Tu equipo",
      items: [
        {
          to: "/historial",
          label: "Actividad del equipo",
          help: "Cada tarea: hecha, rechazada o por aprobar.",
          icon: "historial",
        },
        {
          to: "/equipo",
          label: "Quién es quién",
          help: "Qué hace cada uno y qué nunca hace sin ti.",
          icon: "equipo",
        },
        {
          to: "/alma",
          label: "El alma de tu equipo",
          help: "Voz, trato y reglas con las que habla.",
          icon: "alma",
        },
      ],
    },
    {
      title: "Tu cuenta",
      items: [
        {
          to: "/conectores",
          label: "Conectores",
          help: "Banco (CoDi), Google Calendar, WhatsApp y lo que viene.",
          icon: "conectores",
        },
        {
          to: "/apariencia",
          label: "Apariencia",
          help: "Tema oscuro, claro o el del sistema.",
          icon: "apariencia",
        },
        {
          to: "/ajustes",
          label: "Ajustes",
          help: "Perfil, notificaciones, memoria, sesiones y salir.",
          icon: "ajustes",
        },
      ],
    },
  ];
}

/** Título de la pestaña según la ruta (la más específica primero). */
const TITLES: Array<[RegExp, string]> = [
  [/^\/nuevo/, "Nuevo"],
  [/^\/planes/, "Por aprobar"],
  [/^\/avisos/, "Avisos"],
  [/^\/equipo/, "Tu equipo"],
  [/^\/alma/, "El alma de tu equipo"],
  [/^\/bienvenida/, "Bienvenida"],
  [/^\/historial/, "Actividad del equipo"],
  [/^\/feed/, "Feed"],
  [/^\/finanzas/, "Finanzas"],
  [/^\/conectores/, "Conectores"],
  [/^\/contenido/, "Creación de contenido"],
  [/^\/apariencia/, "Apariencia"],
  [/^\/mas/, "Más"],
  [/^\/agenda/, "Agenda"],
  [/^\/cobros\/.+/, "Cobro"],
  [/^\/cobros/, "Cobros"],
  [/^\/pagos/, "Pagos"],
  [/^\/ajustes/, "Ajustes"],
];

export function titleFor(
  pathname: string,
  v: Pick<Vocab, "client" | "Clients"> = NEUTRAL,
): string {
  if (/^\/pacientes\/.+/.test(pathname)) return cap(v.client);
  if (/^\/pacientes/.test(pathname)) return v.Clients;
  return TITLES.find(([pattern]) => pattern.test(pathname))?.[1] ?? "Chat";
}

/** Rutas que dibuja el router (las pruebas comparan contra el menú). */
export const ROUTES = [
  "/",
  "/chat",
  "/feed",
  "/finanzas",
  "/conectores",
  "/contenido",
  "/apariencia",
  "/mas",
  "/historial",
  "/bienvenida",
  "/agenda",
  "/nuevo",
  "/planes",
  "/cobros",
  "/pagos",
  "/pacientes",
  "/avisos",
  "/equipo",
  "/alma",
  "/ajustes",
] as const;
