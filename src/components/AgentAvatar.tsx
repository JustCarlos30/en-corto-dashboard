// Personajes del equipo, portados de la landing (src/scripts/nube.js): misma
// caja de 120 × 104, mismas siluetas, la misma cara de dos pastillas y color
// plano con la luz apenas sugerida. Es decoración: el nombre va en texto al lado.
import { useId } from "react";
import {
  AGENTS,
  type AgentFace,
  type AgentId,
  type AgentPalette,
  type AgentShape,
} from "../lib/agents";

const INK = "#11140a";
const PALETTES: Record<
  AgentPalette,
  { hi: string; base: string; lo: string; eye: string }
> = {
  lima: { hi: "#d3f748", base: "#c6ef33", lo: "#b3e126", eye: INK },
  nublado: { hi: "#bec69d", base: "#b3bb91", lo: "#a3ab81", eye: INK },
  sol: { hi: "#dcfd57", base: "#d0fa40", lo: "#bfee2f", eye: INK },
  crema: { hi: "#efeee6", base: "#e6e5dc", lo: "#d8d7cd", eye: INK },
  gris: { hi: "#9da093", base: "#93968a", lo: "#86897d", eye: INK },
  humo: { hi: "#4e5247", base: "#474b41", lo: "#3e4138", eye: "#dfe2d3" },
};

type Piece =
  | ["c", number, number, number]
  | ["p", string]
  | ["r", number, number, number, number, number, number?];

const R = 22;
const r = 15;

interface Shape {
  d: Piece[];
  /** Detalles encima del cuerpo, en tono hondo (lo) o tinta (eye). */
  x?: Array<["lo" | "eye", ...Piece]>;
  face: [number, number];
}

const SHAPES: Record<AgentShape, Shape> = {
  nube: {
    d: [
      ["c", 34, 60, r + 2],
      ["c", 57, 47, R],
      ["c", 82, 52, r + 4],
      ["r", 13, 58, 94, 32, r + 1],
    ],
    face: [61, 67],
  },
  agenda: {
    d: [["r", 31, 30, 58, 58, r]],
    x: [
      ["lo", "p", "M31 45V45C31 37 37 30 46 30H74C83 30 89 37 89 45Z"],
      ["eye", "r", 44, 22, 7, 15, 3.5],
      ["eye", "r", 69, 22, 7, 15, 3.5],
    ],
    face: [60, 67],
  },
  campana: {
    d: [
      ["c", 60, 26, 5],
      [
        "p",
        "M60 29C43 29 37 44 37 58V71C37 76 33 79 31 83H89C87 79 83 76 83 71V58C83 44 77 29 60 29Z",
      ],
    ],
    x: [["lo", "c", 60, 88, 6]],
    face: [60, 59],
  },
  recibo: {
    d: [
      [
        "p",
        `M34 38C34 32 38 28 44 28H76C82 28 86 32 86 38V86${[...Array(8)]
          .map((_, i) => `L${86 - (i * 2 + 1) * 3.25} ${i % 2 ? 86 : 81}`)
          .join("")}L34 86Z`,
      ],
    ],
    x: [
      ["lo", "r", 44, 68, 32, 4, 2],
      ["lo", "r", 44, 75, 20, 4, 2],
    ],
    face: [60, 50],
  },
  etiqueta: {
    d: [
      [
        "p",
        "M48 32H84C90 32 94 36 94 42V78C94 84 90 88 84 88H48C45 88 43 87 41 85L28 66C26 63 26 57 28 54L41 35C43 33 45 32 48 32Z",
      ],
    ],
    x: [["eye", "c", 41, 60, 3.6]],
    face: [68, 60],
  },
  carpeta: {
    d: [
      ["r", 28, 32, 30, 18, 7],
      ["r", 28, 38, 64, 50, r],
    ],
    x: [["lo", "r", 28, 50, 64, 4, 0]],
    face: [60, 68],
  },
};

const FACES: Record<
  AgentFace,
  {
    ang: number;
    h: number;
    look: [number, number];
    thin?: number;
    tilt?: [number, number];
    happy?: boolean;
  }
> = {
  escucha: { ang: 18, h: 1, look: [2, 0] },
  lee: { ang: -8, h: 0.9, look: [-5, -3] },
  propone: { ang: 0, h: 1.12, look: [0, -1] },
  manda: { ang: 28, h: 0.95, look: [5, 0] },
  desconfia: { ang: 76, h: 0.82, look: [-4, 2], tilt: [-6, 8], thin: 0.62 },
  yacayo: { ang: 0, h: 1, look: [0, -1], happy: true },
};

const EYE = { w: 7.6, h: 16, gap: 17 };

function PieceEl({ piece, fill }: { piece: Piece; fill?: string }) {
  if (piece[0] === "c")
    return <circle cx={piece[1]} cy={piece[2]} r={piece[3]} fill={fill} />;
  if (piece[0] === "p") return <path d={piece[1]} fill={fill} />;
  const [, x, y, w, h, rx, rot] = piece;
  return (
    <rect
      x={x}
      y={y}
      width={w}
      height={h}
      rx={rx}
      fill={fill}
      transform={rot ? `rotate(${rot} ${x + w / 2} ${y + h / 2})` : undefined}
    />
  );
}

export function AgentAvatar({
  agent,
  size = 32,
  face,
  palette,
}: {
  agent: AgentId;
  /** Alto en px; el ancho sale de la caja 120 × 104. */
  size?: number;
  /** Para momentos puntuales (p. ej. la cara feliz de «¡Ya cayó!»). */
  face?: AgentFace;
  palette?: AgentPalette;
}) {
  const info = AGENTS[agent];
  const shape = SHAPES[info.shape];
  const colors = PALETTES[palette ?? info.palette];
  const f = FACES[face ?? info.face];
  const gradient = `av${useId().replace(/\W/g, "")}`;
  const [fx, fy] = shape.face;
  const [lx, ly] = f.look;
  const gap = EYE.gap - Math.abs(lx) * 0.25;
  const w = EYE.w * (f.thin ?? 1);
  const h = Math.max(w, EYE.h * f.h);
  const fillFor = (key: "lo" | "eye") =>
    key === "lo" ? colors.lo : colors.eye;

  return (
    <svg
      className="agent-avatar"
      viewBox="12 14 96 84"
      width={(size * 96) / 84}
      height={size}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient
          id={gradient}
          gradientUnits="userSpaceOnUse"
          x1="30"
          y1="22"
          x2="90"
          y2="92"
        >
          <stop offset="0" stopColor={colors.hi} />
          <stop offset=".5" stopColor={colors.base} />
          <stop offset="1" stopColor={colors.lo} />
        </linearGradient>
      </defs>
      <g fill={`url(#${gradient})`}>
        {shape.d.map((piece, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: lista fija
          <PieceEl key={i} piece={piece} />
        ))}
      </g>
      {shape.x?.map(([key, ...piece], i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: lista fija
        <PieceEl key={i} piece={piece as Piece} fill={fillFor(key)} />
      ))}
      {f.happy ? (
        <g
          fill="none"
          stroke={colors.eye}
          strokeWidth="4.2"
          strokeLinecap="round"
          transform={`translate(${lx} ${ly})`}
        >
          {[-1, 1].map((s) => {
            const x = fx + (s * EYE.gap) / 2;
            return (
              <path
                key={s}
                d={`M${x - 4.6} ${fy + 1.8}Q${x} ${fy - 4.8} ${x + 4.6} ${fy + 1.8}`}
              />
            );
          })}
        </g>
      ) : (
        [-1, 1].map((s, i) => {
          const cx = fx + (s * gap) / 2 + lx;
          const cy = fy + ly;
          return (
            <rect
              key={s}
              x={cx - w / 2}
              y={cy - h / 2}
              width={w}
              height={h}
              rx={w / 2}
              fill={colors.eye}
              transform={`rotate(${f.ang + (f.tilt?.[i] ?? 0)} ${cx} ${cy})`}
            />
          );
        })
      )}
    </svg>
  );
}

/** Avatar pequeño con el nombre al lado: así firma cada rol lo que propone. */
export function AgentTag({ agent }: { agent: AgentId }) {
  return (
    <span className="agent-tag">
      <AgentAvatar agent={agent} size={18} />
      <span>{AGENTS[agent].name}</span>
    </span>
  );
}
