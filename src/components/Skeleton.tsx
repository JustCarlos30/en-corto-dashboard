// Esqueletos de carga: la forma del contenido real mientras llega, para que
// nada salte cuando aparece. Un solo primitivo (`Skeleton`) y unas cuantas
// composiciones que reusan las mismas clases que la vista real (`.list-row`,
// `.card`, `.feed-item`…), así las medidas coinciden. La región entra con un
// retraso corto (CSS) para que una respuesta rápida no parpadee, y el brillo se
// apaga con `prefers-reduced-motion`.
import type { CSSProperties, ReactNode } from "react";
import { AgentAvatar } from "./AgentAvatar";

type Shape = "line" | "block" | "circle" | "pill";

export function Skeleton({
  w,
  h,
  shape = "line",
  className,
}: {
  /** Ancho CSS (p. ej. "60%" o "4rem"). */
  w?: string;
  /** Alto CSS; por defecto, el de una línea de texto. */
  h?: string;
  shape?: Shape;
  className?: string;
}) {
  const style = {
    ...(w ? { "--sk-w": w } : {}),
    ...(h ? { "--sk-h": h } : {}),
  } as CSSProperties;
  return (
    <span
      className={`sk sk-${shape}${className ? ` ${className}` : ""}`}
      style={style}
      aria-hidden="true"
    />
  );
}

/**
 * Región que está cargando: `aria-busy`, el texto «Cargando…» solo para
 * lectores de pantalla y el dibujo escondido para ellos.
 */
export function SkeletonRegion({
  label = "Cargando",
  className,
  children,
}: {
  label?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={`sk-region${className ? ` ${className}` : ""}`}
      aria-busy="true"
      data-testid="skeleton"
    >
      <span className="sr-only" role="status">
        {label}…
      </span>
      <div aria-hidden="true">{children}</div>
    </div>
  );
}

/** Anchos que varían fila a fila (fijos: nada de azar en pruebas). */
const WIDE = ["62%", "48%", "71%", "55%", "40%", "66%"];
const NARROW = ["38%", "52%", "30%", "45%", "34%", "42%"];
const pick = (list: string[], i: number) => list[i % list.length];
/** Posiciones fijas 0…n-1 (el índice es la identidad de cada hueco). */
const slots = (n: number) => [...Array(n).keys()];

type Trailing = "amount" | "badge" | "btn";

/** Filas de `.list`: hora o fecha, quién, monto y estado. */
export function ListSkeleton({
  label,
  rows = 5,
  lead = "time",
  trailing = ["amount", "badge"],
}: {
  label?: string;
  rows?: number;
  lead?: "time" | "date" | "none";
  trailing?: Trailing[];
}) {
  return (
    <SkeletonRegion label={label}>
      <ul className="list sk-list">
        {slots(rows).map((i) => (
          <li key={i}>
            <div className="list-row">
              {lead !== "none" && (
                <span className="time">
                  <Skeleton w={lead === "date" ? "4rem" : "3rem"} />
                  {lead === "date" && <Skeleton w="2.6rem" h="0.75rem" />}
                </span>
              )}
              <span className="who">
                <Skeleton w={pick(WIDE, i)} />
                <Skeleton w={pick(NARROW, i)} h="0.8rem" />
              </span>
              {trailing.map((t) =>
                t === "amount" ? (
                  <Skeleton key={t} w="4.5rem" />
                ) : t === "badge" ? (
                  <Skeleton key={t} shape="pill" w="5.5rem" h="1.45rem" />
                ) : (
                  <Skeleton key={t} shape="pill" w="3.2rem" h="2rem" />
                ),
              )}
            </div>
          </li>
        ))}
      </ul>
    </SkeletonRegion>
  );
}

/** Tarjetas apiladas (planes por aprobar, historial del equipo). */
export function CardsSkeleton({
  label,
  count = 3,
  lines = 3,
  avatars = false,
}: {
  label?: string;
  count?: number;
  lines?: number;
  avatars?: boolean;
}) {
  return (
    <SkeletonRegion label={label}>
      <div className="stack">
        {slots(count).map((c) => (
          <div key={c} className="card sk-card">
            <div className="sk-card-hdr">
              <Skeleton w={pick(WIDE, c + 1)} h="1.15rem" />
              <Skeleton shape="pill" w="5rem" h="1.45rem" />
            </div>
            {slots(lines).map((l) => (
              <div key={l} className="sk-card-line">
                {avatars && <Skeleton shape="circle" w="1.75rem" h="1.75rem" />}
                <span className="sk-stack">
                  <Skeleton w={pick(WIDE, c + l)} />
                  <Skeleton w={pick(NARROW, c + l)} h="0.8rem" />
                </span>
              </div>
            ))}
          </div>
        ))}
      </div>
    </SkeletonRegion>
  );
}

/** El Feed: avatar del rol y tres líneas por aviso. */
export function FeedSkeleton({
  label,
  rows = 5,
}: {
  label?: string;
  rows?: number;
}) {
  return (
    <SkeletonRegion label={label}>
      <ol className="feed">
        {slots(rows).map((i) => (
          <li key={i} className="feed-item">
            <Skeleton shape="circle" w="2.15rem" h="1.9rem" />
            <div className="feed-body sk-stack">
              <Skeleton w={pick(WIDE, i)} />
              <Skeleton w={pick(WIDE, i + 2)} h="0.85rem" />
              <Skeleton w={pick(NARROW, i)} h="0.75rem" />
            </div>
          </li>
        ))}
      </ol>
    </SkeletonRegion>
  );
}

/** Finanzas: la cifra grande, el avance y las barras de la semana. */
export function MoneySkeleton({ label }: { label?: string }) {
  return (
    <SkeletonRegion label={label}>
      <div className="money-grid">
        <div className="card money-main sk-stack">
          <Skeleton w="45%" h="0.85rem" />
          <Skeleton w="70%" h="2.6rem" className="sk-gap" />
          <Skeleton w="60%" h="0.85rem" />
        </div>
        <div className="card sk-stack">
          <Skeleton w="50%" h="0.85rem" />
          <Skeleton w="40%" h="1.6rem" className="sk-gap" />
          <Skeleton w="100%" h="0.5rem" shape="pill" />
          <Skeleton w="75%" />
          <Skeleton w="65%" />
        </div>
      </div>
      <div className="card sk-bars">
        <Skeleton w="14rem" h="0.85rem" />
        <div className="sk-bars-row">
          {[40, 70, 25, 90, 55, 15, 60].map((h) => (
            <Skeleton key={h} shape="block" w="100%" h={`${h}%`} />
          ))}
        </div>
      </div>
    </SkeletonRegion>
  );
}

/** Detalle (cobro, paciente): título y la ficha `.summary`. */
export function DetailSkeleton({
  label,
  fields = 5,
}: {
  label?: string;
  fields?: number;
}) {
  return (
    <SkeletonRegion label={label}>
      <div className="page-hdr">
        <Skeleton w="14rem" h="2.25rem" />
        <Skeleton shape="pill" w="6rem" h="1.45rem" />
      </div>
      <div className="summary card">
        {slots(fields).map((i) => (
          <span key={i} className="sk-pair">
            <Skeleton w="6rem" h="0.85rem" />
            <Skeleton w={pick(WIDE, i)} />
          </span>
        ))}
      </div>
    </SkeletonRegion>
  );
}

/** La conversación: burbujas de un lado y del otro. */
export function ChatSkeleton({ label }: { label?: string }) {
  const bubbles: Array<[string, "in" | "out", string, number]> = [
    ["a", "in", "68%", 2],
    ["b", "out", "44%", 1],
    ["c", "in", "58%", 3],
    ["d", "out", "36%", 1],
  ];
  return (
    <SkeletonRegion label={label} className="sk-chat">
      {bubbles.map(([key, side, w, lines]) => (
        <div
          key={key}
          className={`bubble ${side} sk-bubble`}
          style={{ width: w }}
        >
          {slots(lines).map((l) => (
            <Skeleton
              key={l}
              w={l === lines - 1 && lines > 1 ? "60%" : "100%"}
            />
          ))}
          <Skeleton w="5rem" h="0.65rem" />
        </div>
      ))}
    </SkeletonRegion>
  );
}

/** Renglones de texto con un botón al lado (ajustes, conexiones, memoria). */
export function RowsSkeleton({
  label,
  rows = 2,
  action = true,
}: {
  label?: string;
  rows?: number;
  action?: boolean;
}) {
  return (
    <SkeletonRegion label={label}>
      <div className="sk-rows">
        {slots(rows).map((i) => (
          <div key={i} className="row between">
            <Skeleton w={pick(WIDE, i)} />
            {action && <Skeleton shape="pill" w="5.5rem" h="2rem" />}
          </div>
        ))}
      </div>
    </SkeletonRegion>
  );
}

/** Casillas de un formulario: etiqueta y campo. */
export function FormSkeleton({
  label,
  fields = 3,
  card = true,
}: {
  label?: string;
  fields?: number;
  card?: boolean;
}) {
  return (
    <SkeletonRegion label={label}>
      <div className={card ? "card form" : undefined}>
        {slots(fields).map((i) => (
          <div key={i} className="field">
            <Skeleton w={pick(NARROW, i)} h="0.85rem" />
            <Skeleton shape="block" w="100%" h="2.6rem" />
          </div>
        ))}
      </div>
    </SkeletonRegion>
  );
}

/** Opciones elegibles (`.picks`): pacientes o citas. */
export function PicksSkeleton({
  label,
  rows = 3,
}: {
  label?: string;
  rows?: number;
}) {
  return (
    <SkeletonRegion label={label}>
      <ul className="picks">
        {slots(rows).map((i) => (
          <li key={i} className="pick sk-pick">
            <Skeleton w={pick(WIDE, i)} />
          </li>
        ))}
      </ul>
    </SkeletonRegion>
  );
}

/** Ruedita para acciones en el lugar (botones, guardados). */
export function Spinner() {
  return <span className="spinner" aria-hidden="true" />;
}

/** Arranque: la nube de En Corto mientras se sabe si hay sesión. */
export function BootLoader({
  label = "Abriendo En Corto",
}: {
  label?: string;
}) {
  return (
    <div className="boot sk-region" aria-busy="true">
      <span className="sr-only" role="status">
        {label}…
      </span>
      <div className="boot-mark" aria-hidden="true">
        <AgentAvatar agent="encorto" size={64} />
        <span className="brand">En Corto</span>
        <span className="boot-bar" />
      </div>
    </div>
  );
}
