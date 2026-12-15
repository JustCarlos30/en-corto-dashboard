// Íconos propios del dashboard: trazo de 1.8 sobre 24 × 24, color del texto.
// Son decoración: el nombre siempre va en texto al lado (o en aria-label).
export type IconName =
  | "chat"
  | "feed"
  | "finanzas"
  | "conectores"
  | "contenido"
  | "apariencia"
  | "mas"
  | "aprobar"
  | "agenda"
  | "nuevo"
  | "pacientes"
  | "cobros"
  | "avisos"
  | "historial"
  | "equipo"
  | "alma"
  | "ajustes"
  | "enviar"
  | "sol"
  | "luna"
  | "pantalla"
  | "banco"
  | "mensajes"
  | "calendario"
  | "correo"
  | "drive"
  | "flecha"
  | "atras";

const PATHS: Record<IconName, string[]> = {
  // Burbuja de chat con cara: dos ojitos de pastilla, como la nube.
  chat: [
    "M5 5.5h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H11l-4.5 3v-3H5a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2Z",
    "M10 10v2.5",
    "M14 10v2.5",
  ],
  feed: [
    "M4 6h.01",
    "M8 6h12",
    "M4 12h.01",
    "M8 12h12",
    "M4 18h.01",
    "M8 18h8",
  ],
  finanzas: ["M4 20h16", "M7 16v-4", "M12 16V7", "M17 16v-7"],
  conectores: [
    "M9 7V3",
    "M15 7V3",
    "M6.5 7h11v4a5.5 5.5 0 0 1-11 0V7Z",
    "M12 16.5V21",
  ],
  contenido: [
    "M12 3.5l1.8 4.7 4.7 1.8-4.7 1.8L12 16.5l-1.8-4.7L5.5 10l4.7-1.8Z",
    "M18.5 16v4",
    "M16.5 18h4",
  ],
  apariencia: ["M12 3.5a8.5 8.5 0 1 0 0 17", "M12 3.5a8.5 8.5 0 0 1 0 17V3.5Z"],
  mas: ["M5 5h5v5H5z", "M14 5h5v5h-5z", "M5 14h5v5H5z", "M14 14h5v5h-5z"],
  aprobar: [
    "M12 3.5a8.5 8.5 0 1 1 0 17 8.5 8.5 0 0 1 0-17Z",
    "M8.5 12.2l2.4 2.3 4.6-4.8",
  ],
  agenda: ["M4.5 6.5h15v13h-15z", "M4.5 10.5h15", "M8.5 4v4", "M15.5 4v4"],
  nuevo: ["M12 5v14", "M5 12h14"],
  pacientes: [
    "M12 11.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z",
    "M5 20c.8-3.7 3.6-5.5 7-5.5s6.2 1.8 7 5.5",
  ],
  cobros: [
    "M6.5 3.5h11v17l-2.2-1.5-2.1 1.5-2.2-1.5-2.2 1.5-2.3-1.5Z",
    "M9.5 8.5h5",
    "M9.5 12h5",
  ],
  avisos: ["M6.5 16.5V11a5.5 5.5 0 0 1 11 0v5.5l1.5 1.5H5Z", "M10 20.5h4"],
  historial: ["M4 12a8 8 0 1 0 2.4-5.7", "M4 4.5v4h4", "M12 8v4.5l3 1.8"],
  // Dos nubecitas: tu equipo.
  equipo: [
    "M3.5 16.5a3 3 0 0 1 1.2-5.7 4 4 0 0 1 7.6 1.4 2.2 2.2 0 0 1-.3 4.3Z",
    "M13.5 9.2a3.6 3.6 0 0 1 6.4 2.4 2.3 2.3 0 0 1-.4 4.9H15",
  ],
  alma: ["M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10Z"],
  ajustes: ["M5 7h8", "M17 7h2", "M15 5v4", "M5 17h2", "M11 17h8", "M9 15v4"],
  enviar: ["M4.5 12h13", "M12.5 6l6 6-6 6"],
  sol: [
    "M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z",
    "M12 2.5v2",
    "M12 19.5v2",
    "M2.5 12h2",
    "M19.5 12h2",
    "M5.3 5.3l1.4 1.4",
    "M17.3 17.3l1.4 1.4",
    "M5.3 18.7l1.4-1.4",
    "M17.3 6.7l1.4-1.4",
  ],
  luna: ["M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10Z"],
  pantalla: ["M3.5 5h17v11h-17z", "M9 20h6", "M12 16v4"],
  banco: [
    "M4 9.5L12 4l8 5.5",
    "M5 10v8",
    "M9.5 10v8",
    "M14.5 10v8",
    "M19 10v8",
    "M3.5 20h17",
  ],
  // Globo de mensajes genérico: nunca el logo de WhatsApp.
  mensajes: [
    "M5.5 5h13a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2H11l-4.5 3.5v-3.5h-1a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z",
    "M8 9.5h8",
    "M8 12.5h5",
  ],
  calendario: [
    "M4.5 6.5h15v13h-15z",
    "M4.5 10.5h15",
    "M8.5 4v4",
    "M15.5 4v4",
    "M9 14.5h2",
  ],
  correo: ["M3.5 6h17v12h-17z", "M4 6.5l8 6 8-6"],
  drive: ["M3.5 7.5h6l2 2h9v9h-17z"],
  flecha: ["M9 6l6 6-6 6"],
  atras: ["M19 12H5.5", "M11 6l-6 6 6 6"],
};

export function Icon({
  name,
  size = 20,
  className,
}: {
  name: IconName;
  size?: number;
  className?: string;
}) {
  return (
    <svg
      className={className ? `icon ${className}` : "icon"}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {PATHS[name].map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}

/**
 * La marca del dashboard: la nube de En Corto hecha burbuja de chat (con su
 * colita), y detrás un compañero del equipo. Lima sobre casi negro.
 */
export function BrandMark({ size = 32 }: { size?: number }) {
  return (
    <svg
      className="brand-mark"
      width={size}
      height={size}
      viewBox="0 0 64 64"
      aria-hidden="true"
      focusable="false"
    >
      <rect width="64" height="64" rx="16" fill="#0e0f0c" />
      <path
        d="M41 14.5a8 8 0 0 1 13.2 5.6 6 6 0 0 1-1.7 11.6H44"
        fill="#93968a"
      />
      <path
        d="M17 47.5c-5.2 0-9-3.7-9-8.6 0-4.3 3-7.8 7.2-8.5C16.6 23.9 22 19.5 28.2 19.5c5.4 0 10 3.2 12 7.9 4.9.4 8.8 4.4 8.8 9.6 0 5.5-4.4 9.9-10 9.9H27l-8.5 6v-5.4Z"
        fill="#c8f135"
      />
      <rect x="23.5" y="31" width="4.4" height="9" rx="2.2" fill="#11140a" />
      <rect x="33.5" y="31" width="4.4" height="9" rx="2.2" fill="#11140a" />
    </svg>
  );
}
