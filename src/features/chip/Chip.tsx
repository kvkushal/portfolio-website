"use client";

import { useCallback, useId, type CSSProperties, type ReactNode } from "react";
import { useSite } from "@/lib/store";
import { cn } from "@/lib/utils";
import { PACKET_POOL } from "./engine";
import { FACES, GRID, LED_COUNT, type FaceName } from "./faces";
import {
  ANTENNA,
  ANTENNA_PIVOT,
  ASPECT,
  BOARD,
  FEET,
  FOOT_PINS,
  HOLE_COLS,
  HOLE_ORIGIN,
  HOLE_PITCH,
  HOLE_ROWS,
  MATRIX,
  MODULE,
  TX_LED,
  VIEW_H,
  VIEW_W,
} from "./geometry";
import type { ChipBrain } from "./useChipBrain";

export interface ChipProps {
  /** Height in CSS pixels. At 88 one drawing unit is one pixel. */
  size?: number;
  /** Face for a static Chip. A live Chip (with `brain`) ignores it. */
  face?: FaceName;
  /** Small racing helmet, for the F1 project page. */
  helmet?: boolean;
  className?: string;
  /** Live behaviour from useChipBrain(). Without it Chip is a still drawing. */
  brain?: ChipBrain;
  /** Accessible name. Without one Chip is decorative and hidden from assistive tech. */
  title?: string;
}

const LEDS = Array.from({ length: LED_COUNT }, (_, i) => ({
  i,
  cx: MATRIX.x + MATRIX.pitch / 2 + (i % GRID) * MATRIX.pitch,
  cy: MATRIX.y + MATRIX.pitch / 2 + Math.floor(i / GRID) * MATRIX.pitch,
}));

const SHIELD = { x: MODULE.x + 1, y: MODULE.y + 1.1, w: 17.6, h: 15.8 } as const;
const PAD_X = Array.from({ length: 14 }, (_, i) => MODULE.x + 1.6 + i * 1.27);
const PAD_Y = Array.from({ length: 10 }, (_, i) => MODULE.y + 3.25 + i * 1.27);

/** A small 2D code like the one laser-marked on real modules (pattern is arbitrary). */
const CODE_PATH = (() => {
  const n = 10;
  const cell = 0.3;
  let seed = 0x32e5;
  const bit = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return (seed >> 16) & 1;
  };
  let d = "";
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const finder = c === 0 || r === n - 1;
      const timing = (r === 0 && c % 2 === 0) || (c === n - 1 && r % 2 === 1);
      if (finder || timing || (r > 0 && c < n - 1 && bit())) {
        d += `M${(c * cell).toFixed(2)} ${(r * cell).toFixed(2)}h${cell}v${cell}h-${cell}z`;
      }
    }
  }
  return d;
})();

/** Meandered inverted-F antenna trace in the module's antenna area. */
const ANTENNA_TRACE = (() => {
  const x0 = MODULE.x + 19.25;
  const x1 = MODULE.x + MODULE.w - 0.75;
  const y = (v: number) => MODULE.y + v;
  const pts: [number, number][] = [
    [x0 - 0.6, y(15.9)],
    [x0 + 0.5, y(15.9)],
    [x0 + 0.5, y(1.3)],
    [x1, y(1.3)],
    [x1, y(3.5)],
    [x0 + 1.6, y(3.5)],
    [x0 + 1.6, y(5.7)],
    [x1, y(5.7)],
    [x1, y(7.9)],
    [x0 + 1.6, y(7.9)],
    [x0 + 1.6, y(10.1)],
    [x1, y(10.1)],
    [x1, y(12.3)],
    [x0 + 1.6, y(12.3)],
  ];
  return pts.map(([px, py], k) => `${k ? "L" : "M"}${px.toFixed(2)} ${py.toFixed(2)}`).join("");
})();

const NEUTRAL = FACES.neutral;

/**
 * Chip: an ESP32-WROOM-32 on a perf board, with an 8×8 LED matrix for a
 * face, a stubby LoRa antenna and two pin headers for feet. Drawn in SVG at
 * real proportions. Pass `brain` from useChipBrain() to bring it to life.
 */
export function Chip({ size = 88, face = "neutral", helmet = false, className, brain, title }: ChipProps) {
  const u = `chip${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const id = (name: string) => `${u}-${name}`;
  const url = (name: string) => `url(#${id(name)})`;
  const frame = brain ? NEUTRAL : FACES[face];
  const small = size < 100;
  const refs = brain?.refs;

  const helmetRef = useCallback(
    (el: SVGGElement | null) => {
      if (!el || !brain || useSite.getState().reducedMotion) return;
      el.animate(
        [
          { transform: "translateY(-16px)", opacity: 0 },
          { transform: "translateY(0.8px)", opacity: 1, offset: 0.72 },
          { transform: "translateY(0)", opacity: 1 },
        ],
        { duration: 560, easing: "cubic-bezier(0.16, 1, 0.3, 1)" },
      );
    },
    [brain],
  );

  const rootStyle: CSSProperties = { width: size * ASPECT, height: size };

  return (
    <div
      ref={refs?.root}
      className={cn("relative shrink-0 select-none", className)}
      style={rootStyle}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      {/* Contact shadow on the floor. It stays put when Chip moves. */}
      <div
        ref={refs?.shadow}
        className="pointer-events-none absolute"
        style={{
          left: "-4%",
          right: "-4%",
          bottom: `${-size * 0.022}px`,
          height: `${size * 0.05}px`,
          background: "radial-gradient(closest-side, rgb(0 0 0 / 0.62), rgb(0 0 0 / 0.28) 55%, rgb(0 0 0 / 0))",
          transformOrigin: "50% 50%",
        }}
      />
      <div ref={refs?.body} className="absolute inset-0" style={{ transformOrigin: "0 0", willChange: brain ? "transform" : undefined }}>
        <svg
          viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
          width="100%"
          height="100%"
          overflow="visible"
          focusable="false"
          aria-hidden="true"
          style={{ display: "block", overflow: "visible" }}
        >
          <Defs id={id} />

          {/* Perf board */}
          <rect x={BOARD.x} y={BOARD.y} width={BOARD.w} height={BOARD.h} rx={0.9} fill={url("board")} />
          <rect x={BOARD.x} y={BOARD.y} width={BOARD.w} height={BOARD.h} rx={0.9} fill="#fff" filter={url("grain")} opacity={0.3} />
          <rect
            x={HOLE_ORIGIN.x - HOLE_PITCH / 2}
            y={HOLE_ORIGIN.y - HOLE_PITCH / 2}
            width={HOLE_COLS * HOLE_PITCH}
            height={HOLE_ROWS * HOLE_PITCH}
            fill={url("holes")}
            opacity={small ? 0.68 : 1}
          />
          <rect x={BOARD.x} y={BOARD.y} width={BOARD.w} height={BOARD.h} rx={0.9} fill={url("boardLight")} />
          <path
            d={`M${BOARD.x + 0.5} ${BOARD.y + BOARD.h - 0.6}V${BOARD.y + 0.9}Q${BOARD.x + 0.5} ${BOARD.y + 0.5} ${BOARD.x + 0.9} ${BOARD.y + 0.5}H${BOARD.w - 0.9}`}
            fill="none"
            stroke="#c9d78b"
            strokeOpacity={0.35}
            strokeWidth={0.28}
          />
          <path
            d={`M${BOARD.w - 0.45} ${BOARD.y + 1}V${BOARD.y + BOARD.h - 0.9}Q${BOARD.w - 0.45} ${BOARD.y + BOARD.h - 0.45} ${BOARD.w - 0.9} ${BOARD.y + BOARD.h - 0.45}H${BOARD.x + 1}`}
            fill="none"
            stroke="#2b3412"
            strokeOpacity={0.55}
            strokeWidth={0.3}
          />

          {/* A short hand-soldered bus between three holes, bottom left */}
          <SolderBus x={HOLE_ORIGIN.x + HOLE_PITCH * 1} y={HOLE_ORIGIN.y + HOLE_PITCH * 22} holes={3} url={url} />

          {/* Shadows the parts cast on the board */}
          <g filter={url("soft")} fill="#0b1004">
            <rect x={MATRIX.x + 0.5} y={MATRIX.y + 1} width={MATRIX.size} height={MATRIX.size} rx={0.8} opacity={0.6} />
            <rect x={MODULE.x + 0.35} y={MODULE.y + 0.6} width={MODULE.w} height={MODULE.h} rx={0.5} opacity={0.45} />
            <rect x={ANTENNA.cx - 3} y={BOARD.y + 0.2} width={6.6} height={2.6} opacity={0.35} />
          </g>

          <Module url={url} />
          <Matrix id={id} url={url} frame={frame} refs={refs} />
          <Feet url={url} />
          <TxLed url={url} refs={refs} />
          <AntennaBase url={url} />

          {helmet ? <Helmet url={url} ref={helmetRef} /> : null}

          <AntennaFlex url={url} refs={refs} />

          {/* Packets leaving the antenna while Chip waits for an answer */}
          {brain ? (
            <g pointerEvents="none">
              {Array.from({ length: PACKET_POOL }, (_, i) => (
                <g key={i} ref={refs?.packet[i]} style={{ opacity: 0 }}>
                  <rect x={-2.2} y={-0.95} width={4.4} height={1.9} rx={0.95} fill="#ff7a24" filter={url("spark")} />
                  <rect x={-1.7} y={-0.55} width={3.4} height={1.1} rx={0.55} fill="#ffc98a" />
                  <rect x={-1.1} y={-0.28} width={2.2} height={0.56} rx={0.28} fill="#fff3e2" />
                </g>
              ))}
            </g>
          ) : null}
        </svg>
      </div>
    </div>
  );
}

type IdFn = (name: string) => string;
type UrlFn = (name: string) => string;

function Defs({ id }: { id: IdFn }) {
  return (
    <defs>
      {/* Board: lit from the top left. */}
      <linearGradient id={id("board")} x1="0" y1="0" x2="0.9" y2="1">
        <stop offset="0" stopColor="#7f8e45" />
        <stop offset="0.45" stopColor="#6b7a36" />
        <stop offset="1" stopColor="#4c5925" />
      </linearGradient>
      <radialGradient id={id("boardLight")} cx="0.22" cy="0.12" r="0.95">
        <stop offset="0" stopColor="#fff" stopOpacity="0.1" />
        <stop offset="0.6" stopColor="#fff" stopOpacity="0" />
        <stop offset="1" stopColor="#000" stopOpacity="0.18" />
      </radialGradient>
      <pattern id={id("holes")} patternUnits="userSpaceOnUse" x={HOLE_ORIGIN.x - HOLE_PITCH / 2} y={HOLE_ORIGIN.y - HOLE_PITCH / 2} width={HOLE_PITCH} height={HOLE_PITCH}>
        <circle cx={HOLE_PITCH / 2} cy={HOLE_PITCH / 2} r={0.6} fill="#b9c873" opacity={0.24} />
        <circle cx={HOLE_PITCH / 2} cy={HOLE_PITCH / 2} r={0.5} fill="#10150a" />
        <path d={`M${HOLE_PITCH / 2 - 0.4} ${HOLE_PITCH / 2 + 0.3}a0.52 0.52 0 0 0 0.8 0`} fill="none" stroke="#9aab55" strokeWidth={0.1} opacity={0.5} />
      </pattern>
      <filter id={id("grain")} x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
        <feTurbulence type="fractalNoise" baseFrequency="2.2 0.07" numOctaves={2} seed={4} result="n" />
        <feColorMatrix in="n" type="matrix" values="0 0 0 0 0.12  0 0 0 0 0.16  0 0 0 0 0.04  -1.1 0 0 0 0.62" result="dark" />
        <feColorMatrix in="n" type="matrix" values="0 0 0 0 0.84  0 0 0 0 0.9  0 0 0 0 0.62  1.1 0 0 0 -0.56" result="light" />
        <feMerge result="m">
          <feMergeNode in="dark" />
          <feMergeNode in="light" />
        </feMerge>
        <feComposite in="m" in2="SourceAlpha" operator="in" />
      </filter>
      <filter id={id("soft")} x="-20%" y="-20%" width="140%" height="140%">
        <feGaussianBlur stdDeviation="0.75" />
      </filter>

      {/* LED matrix */}
      <linearGradient id={id("matrix")} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#1b1c1f" />
        <stop offset="1" stopColor="#0b0c0e" />
      </linearGradient>
      <radialGradient id={id("off")} cx="0.45" cy="0.42" r="0.62">
        <stop offset="0" stopColor="#272524" />
        <stop offset="0.8" stopColor="#201f1e" />
        <stop offset="1" stopColor="#191818" />
      </radialGradient>
      <radialGradient id={id("on")} cx="0.5" cy="0.48" r="0.55">
        <stop offset="0" stopColor="#fff6e6" />
        <stop offset="0.3" stopColor="#ffd394" />
        <stop offset="0.72" stopColor="#ff9c40" />
        <stop offset="1" stopColor="#ea6a1e" />
      </radialGradient>
      <pattern id={id("ledsOff")} patternUnits="userSpaceOnUse" x={MATRIX.x} y={MATRIX.y} width={MATRIX.pitch} height={MATRIX.pitch}>
        <circle cx={MATRIX.pitch / 2} cy={MATRIX.pitch / 2} r={MATRIX.ledR} fill={`url(#${id("off")})`} />
        <circle cx={MATRIX.pitch / 2} cy={MATRIX.pitch / 2} r={MATRIX.ledR - 0.08} fill="none" stroke="#060607" strokeWidth={0.16} />
        <ellipse cx={MATRIX.pitch / 2 - 0.5} cy={MATRIX.pitch / 2 - 0.62} rx={0.55} ry={0.3} fill="#fff" opacity={0.07} />
      </pattern>
      <filter
        id={id("glow")}
        filterUnits="userSpaceOnUse"
        x={MATRIX.x - 8}
        y={MATRIX.y - 8}
        width={MATRIX.size + 16}
        height={MATRIX.size + 16}
        colorInterpolationFilters="sRGB"
      >
        <feGaussianBlur in="SourceGraphic" stdDeviation="0.95" result="near" />
        <feGaussianBlur in="SourceGraphic" stdDeviation="3" result="far" />
        <feColorMatrix in="far" type="matrix" values="1 0 0 0 0  0 0.78 0 0 0  0 0 0.6 0 0  0 0 0 0.55 0" result="farWarm" />
        <feMerge>
          <feMergeNode in="farWarm" />
          <feMergeNode in="near" />
        </feMerge>
      </filter>
      <filter id={id("spark")} x="-100%" y="-200%" width="300%" height="500%">
        <feGaussianBlur stdDeviation="0.6" />
      </filter>

      {/* Metals and plastics */}
      <linearGradient id={id("shield")} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#c9ced3" />
        <stop offset="0.16" stopColor="#b3b9bf" />
        <stop offset="0.55" stopColor="#949ba3" />
        <stop offset="0.86" stopColor="#a6acb3" />
        <stop offset="1" stopColor="#8d949c" />
      </linearGradient>
      <linearGradient id={id("sheen")} x1="0" y1="0" x2="1" y2="0.7">
        <stop offset="0" stopColor="#fff" stopOpacity="0" />
        <stop offset="0.34" stopColor="#fff" stopOpacity="0" />
        <stop offset="0.46" stopColor="#fff" stopOpacity="0.3" />
        <stop offset="0.6" stopColor="#fff" stopOpacity="0" />
        <stop offset="1" stopColor="#fff" stopOpacity="0" />
      </linearGradient>
      <filter id={id("brush")} x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
        <feTurbulence type="fractalNoise" baseFrequency="0.028 2.1" numOctaves={2} seed={11} result="n" />
        <feColorMatrix in="n" type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  1.7 0 0 0 -0.78" result="light" />
        <feColorMatrix in="n" type="matrix" values="0 0 0 0 0.25  0 0 0 0 0.27  0 0 0 0 0.3  -1.7 0 0 0 0.66" result="dark" />
        <feMerge result="m">
          <feMergeNode in="dark" />
          <feMergeNode in="light" />
        </feMerge>
        <feComposite in="m" in2="SourceAlpha" operator="in" />
      </filter>
      <linearGradient id={id("gold")} x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stopColor="#7d5d1c" />
        <stop offset="0.38" stopColor="#e9c56b" />
        <stop offset="0.55" stopColor="#f7dd94" />
        <stop offset="0.75" stopColor="#c39a3e" />
        <stop offset="1" stopColor="#80621f" />
      </linearGradient>
      <linearGradient id={id("goldV")} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#f2d488" />
        <stop offset="0.5" stopColor="#c99f45" />
        <stop offset="1" stopColor="#8a6a24" />
      </linearGradient>
      <radialGradient id={id("solder")} cx="0.38" cy="0.32" r="0.72">
        <stop offset="0" stopColor="#e4e7e9" />
        <stop offset="0.4" stopColor="#aab0b5" />
        <stop offset="1" stopColor="#62686e" />
      </radialGradient>
      <linearGradient id={id("rubber")} x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stopColor="#0d0e0f" />
        <stop offset="0.28" stopColor="#26282b" />
        <stop offset="0.42" stopColor="#3a3d41" />
        <stop offset="0.62" stopColor="#202225" />
        <stop offset="1" stopColor="#0b0c0d" />
      </linearGradient>
      <linearGradient id={id("plastic")} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#3a3d42" />
        <stop offset="0.3" stopColor="#24262a" />
        <stop offset="1" stopColor="#141517" />
      </linearGradient>
      <linearGradient id={id("pcb")} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#1d2026" />
        <stop offset="1" stopColor="#121419" />
      </linearGradient>
      <linearGradient id={id("shell")} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#d9dcdf" />
        <stop offset="0.55" stopColor="#b4b9be" />
        <stop offset="1" stopColor="#80868d" />
      </linearGradient>
      <radialGradient id={id("shellLight")} cx="0.3" cy="0.16" r="0.5">
        <stop offset="0" stopColor="#fff" stopOpacity="0.6" />
        <stop offset="1" stopColor="#fff" stopOpacity="0" />
      </radialGradient>
      <linearGradient id={id("visor")} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#15171b" stopOpacity="0.16" />
        <stop offset="0.35" stopColor="#15171b" stopOpacity="0" />
        <stop offset="1" stopColor="#15171b" stopOpacity="0.06" />
      </linearGradient>
      <linearGradient id={id("visorGlint")} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#fff" stopOpacity="0" />
        <stop offset="0.22" stopColor="#fff" stopOpacity="0.08" />
        <stop offset="0.3" stopColor="#fff" stopOpacity="0.01" />
        <stop offset="0.36" stopColor="#fff" stopOpacity="0.045" />
        <stop offset="0.42" stopColor="#fff" stopOpacity="0" />
        <stop offset="1" stopColor="#fff" stopOpacity="0" />
      </linearGradient>
    </defs>
  );
}

/** A solder bridge joining a row of holes, the way a perf board gets wired. */
function SolderBus({ x, y, holes, url }: { x: number; y: number; holes: number; url: UrlFn }) {
  const end = x + (holes - 1) * HOLE_PITCH;
  return (
    <g>
      <path d={`M${x} ${y + 0.16}H${end}`} stroke="#1b2108" strokeOpacity={0.5} strokeWidth={0.95} strokeLinecap="round" />
      <path d={`M${x} ${y}H${end}`} stroke="#8d9399" strokeWidth={0.62} strokeLinecap="round" />
      <path d={`M${x + 0.3} ${y - 0.14}H${end - 0.3}`} stroke="#d9dde0" strokeOpacity={0.7} strokeWidth={0.14} strokeLinecap="round" />
      {Array.from({ length: holes }, (_, k) => (
        <Joint key={k} x={x + k * HOLE_PITCH} y={y} r={0.66} url={url} />
      ))}
    </g>
  );
}

function Joint({ x, y, r = 0.72, url }: { x: number; y: number; r?: number; url: UrlFn }) {
  return (
    <g>
      <circle cx={x + 0.12} cy={y + 0.2} r={r} fill="#1b2108" opacity={0.5} />
      <circle cx={x} cy={y} r={r} fill={url("solder")} />
      <circle cx={x - r * 0.3} cy={y - r * 0.34} r={r * 0.2} fill="#fff" opacity={0.55} />
    </g>
  );
}

function Module({ url }: { url: UrlFn }) {
  const m = MODULE;
  const s = SHIELD;
  return (
    <g>
      {/* Solder fillets where the castellated pads meet the board */}
      <g fill={url("solder")}>
        {PAD_X.map((x) => (
          <g key={`t${x}`}>
            <ellipse cx={x} cy={m.y - 0.05} rx={0.48} ry={0.34} />
            <ellipse cx={x} cy={m.y + m.h + 0.05} rx={0.48} ry={0.34} />
          </g>
        ))}
        {PAD_Y.map((y) => (
          <ellipse key={`l${y}`} cx={m.x - 0.05} cy={y} rx={0.34} ry={0.48} />
        ))}
      </g>

      <rect x={m.x} y={m.y} width={m.w} height={m.h} rx={0.4} fill={url("pcb")} />
      <rect x={m.x + 0.15} y={m.y + 0.12} width={m.w - 0.3} height={0.2} fill="#3a3f48" opacity={0.6} />

      {/* Castellated pads: gold half-holes along three edges */}
      <g fill={url("goldV")}>
        {PAD_X.map((x) => (
          <g key={x}>
            <rect x={x - 0.38} y={m.y} width={0.76} height={0.95} />
            <rect x={x - 0.38} y={m.y + m.h - 0.95} width={0.76} height={0.95} />
          </g>
        ))}
        {PAD_Y.map((y) => (
          <rect key={y} x={m.x} y={y - 0.38} width={0.95} height={0.76} />
        ))}
      </g>
      <g fill="#20240f">
        {PAD_X.map((x) => (
          <g key={x}>
            <path d={`M${x - 0.3} ${m.y}a0.3 0.3 0 0 0 0.6 0z`} />
            <path d={`M${x - 0.3} ${m.y + m.h}a0.3 0.3 0 0 1 0.6 0z`} />
          </g>
        ))}
        {PAD_Y.map((y) => (
          <path key={y} d={`M${m.x} ${y - 0.3}a0.3 0.3 0 0 1 0 0.6z`} />
        ))}
      </g>

      {/* PCB antenna under the solder mask */}
      <path d={ANTENNA_TRACE} fill="none" stroke="#2b2a27" strokeWidth={0.46} strokeLinejoin="round" />
      <path d={ANTENNA_TRACE} fill="none" stroke="#45403a" strokeWidth={0.12} strokeLinejoin="round" transform="translate(-0.08 -0.09)" opacity={0.7} />

      {/* Metal shield: satin finish, brushed, stamped edge */}
      <rect x={s.x} y={s.y} width={s.w} height={s.h} rx={0.55} fill={url("shield")} />
      <rect x={s.x} y={s.y} width={s.w} height={s.h} rx={0.55} fill="#fff" filter={url("brush")} opacity={0.55} />
      <rect x={s.x} y={s.y} width={s.w} height={s.h} rx={0.55} fill={url("sheen")} />
      <rect x={s.x + 0.12} y={s.y + 0.12} width={s.w - 0.24} height={s.h - 0.24} rx={0.45} fill="none" stroke="#eef1f3" strokeWidth={0.16} opacity={0.7} />
      <rect x={s.x} y={s.y} width={s.w} height={s.h} rx={0.55} fill="none" stroke="#7d848b" strokeWidth={0.22} />
      <rect x={s.x + 0.75} y={s.y + 0.75} width={s.w - 1.5} height={s.h - 1.5} rx={0.3} fill="none" stroke="#9da3aa" strokeWidth={0.12} opacity={0.55} />

      {/* Laser etching */}
      <g className="font-mono" fontSize={1.62} letterSpacing={0.05} textAnchor="middle">
        <text x={s.x + s.w / 2} y={s.y + s.h / 2 + 0.78} fill="#f4f6f8" opacity={0.42} transform="translate(0 0.1)">
          ESP32-WROOM-32
        </text>
        <text x={s.x + s.w / 2} y={s.y + s.h / 2 + 0.78} fill="#666c73">
          ESP32-WROOM-32
        </text>
      </g>
      <circle cx={s.x + 1.15} cy={s.y + 1.1} r={0.42} fill="#8a9097" />
      <circle cx={s.x + 1.1} cy={s.y + 1.04} r={0.3} fill="#a9afb5" />
      <path d={CODE_PATH} transform={`translate(${s.x + 1.05} ${s.y + s.h - 4.15})`} fill="#737980" opacity={0.85} />
    </g>
  );
}

function Matrix({
  id,
  url,
  frame,
  refs,
}: {
  id: IdFn;
  url: UrlFn;
  frame: Float32Array;
  refs: ChipBrain["refs"] | undefined;
}) {
  const x = MATRIX.x;
  const y = MATRIX.y;
  const n = MATRIX.size;
  return (
    <g>
      <rect x={x} y={y} width={n} height={n} rx={0.6} fill={url("matrix")} />
      <rect x={x + 0.3} y={y + 0.3} width={n - 0.6} height={n - 0.6} rx={0.45} fill="none" stroke="#000" strokeOpacity={0.55} strokeWidth={0.22} />
      <path d={`M${x + 0.6} ${y + 0.22}H${x + n - 0.6}`} stroke="#4a4e55" strokeWidth={0.22} opacity={0.85} />
      <path d={`M${x + 0.22} ${y + 0.7}V${y + n - 0.7}`} stroke="#33363b" strokeWidth={0.18} opacity={0.8} />
      <rect x={x} y={y} width={n} height={n} fill={url("ledsOff")} />

      <use href={`#${id("lit")}`} filter={url("glow")} />
      <g id={id("lit")} fill={url("on")}>
        {LEDS.map((led) => (
          <circle key={led.i} ref={refs?.led[led.i]} cx={led.cx} cy={led.cy} r={MATRIX.ledR} opacity={frame[led.i]} />
        ))}
      </g>
    </g>
  );
}

function Feet({ url }: { url: UrlFn }) {
  return (
    <g>
      {FOOT_PINS.map((pins, side) => {
        const left = pins[0] - HOLE_PITCH / 2;
        const width = HOLE_PITCH * pins.length;
        return (
          <g key={side}>
            {pins.map((cx) => (
              <g key={cx}>
                <rect x={cx - FEET.pinW / 2} y={FEET.y + FEET.plasticH} width={FEET.pinW} height={FEET.pinH - 0.3} fill={url("gold")} />
                <path
                  d={`M${cx - FEET.pinW / 2} ${FEET.y + FEET.plasticH + FEET.pinH - 0.3}h${FEET.pinW}l-0.16 0.3h${-(FEET.pinW - 0.32)}z`}
                  fill="#9c7a2e"
                />
                <Joint x={cx} y={HOLE_ORIGIN.y + HOLE_PITCH * (HOLE_ROWS - 1)} url={url} />
              </g>
            ))}
            <rect x={left} y={FEET.y} width={width} height={FEET.plasticH} rx={0.18} fill={url("plastic")} stroke="#44474d" strokeWidth={0.12} />
            <path d={`M${left + 0.25} ${FEET.y + 0.2}H${left + width - 0.25}`} stroke="#5a5e65" strokeWidth={0.16} />
            {pins.slice(1).map((cx) => (
              <path key={cx} d={`M${cx - HOLE_PITCH / 2} ${FEET.y + 0.35}V${FEET.y + FEET.plasticH - 0.2}`} stroke="#060607" strokeWidth={0.2} />
            ))}
          </g>
        );
      })}
    </g>
  );
}

function TxLed({ url, refs }: { url: UrlFn; refs: ChipBrain["refs"] | undefined }) {
  const l = TX_LED;
  return (
    <g>
      <rect x={l.x - 0.45} y={l.y + 0.05} width={0.55} height={l.h - 0.1} fill={url("solder")} />
      <rect x={l.x + l.w - 0.1} y={l.y + 0.05} width={0.55} height={l.h - 0.1} fill={url("solder")} />
      <rect x={l.x} y={l.y} width={l.w} height={l.h} rx={0.1} fill="#d7d1c3" />
      <rect x={l.x + 0.3} y={l.y + 0.18} width={l.w - 0.6} height={l.h - 0.36} rx={0.12} fill="#a69c88" />
      <g ref={refs?.tx} style={{ opacity: 0 }}>
        <ellipse cx={l.x + l.w / 2} cy={l.y + l.h / 2} rx={1.6} ry={1.2} fill="#ff7a24" filter={url("spark")} opacity={0.9} />
        <rect x={l.x + 0.3} y={l.y + 0.18} width={l.w - 0.6} height={l.h - 0.36} rx={0.12} fill="#ffe2bd" />
      </g>
    </g>
  );
}

/** Edge-mount SMA connector: fixed to the board. */
function AntennaBase({ url }: { url: UrlFn }) {
  const cx = ANTENNA.cx;
  const base = ANTENNA.baseY;
  return (
    <g>
      {/* Edge-mount SMA: legs soldered to the board front, body above the edge */}
      <rect x={cx - 3.1} y={base - 0.2} width={1.05} height={2.6} fill={url("gold")} />
      <rect x={cx + 2.05} y={base - 0.2} width={1.05} height={2.6} fill={url("gold")} />
      <rect x={cx - 0.42} y={base - 0.2} width={0.84} height={2.9} fill={url("gold")} />
      <ellipse cx={cx - 2.58} cy={base + 2.3} rx={0.9} ry={0.55} fill={url("solder")} />
      <ellipse cx={cx + 2.58} cy={base + 2.3} rx={0.9} ry={0.55} fill={url("solder")} />
      <ellipse cx={cx} cy={base + 2.6} rx={0.75} ry={0.5} fill={url("solder")} />
      <rect x={cx - 3.2} y={base - 3.64} width={6.4} height={3.64} rx={0.3} fill={url("gold")} />
      <path d={`M${cx - 3.2} ${base - 3.64}h6.4`} stroke="#fff3c8" strokeWidth={0.16} opacity={0.7} />
      <rect x={cx - 2.5} y={ANTENNA_PIVOT.y} width={5} height={base - 3.64 - ANTENNA_PIVOT.y} fill={url("gold")} />
      <g stroke="#7b5b1c" strokeWidth={0.16} opacity={0.75}>
        {[0, 1, 2, 3, 4].map((k) => (
          <path key={k} d={`M${cx - 2.5} ${ANTENNA_PIVOT.y + 0.45 + k * 0.7}l5 -0.3`} />
        ))}
      </g>
    </g>
  );
}

/** The nut and rubber antenna, which flex about the top of the SMA barrel. */
function AntennaFlex({ url, refs }: { url: UrlFn; refs: ChipBrain["refs"] | undefined }) {
  const cx = ANTENNA.cx;
  return (
    <g>
      <g ref={refs?.antenna}>
        <path
          d={`M${cx - 3.5} ${ANTENNA_PIVOT.y}h7l-0.45 -2.7h-6.1z`}
          fill={url("gold")}
        />
        <path d={`M${cx - 1.15} ${ANTENNA_PIVOT.y}l0.12 -2.7M${cx + 1.15} ${ANTENNA_PIVOT.y}l-0.12 -2.7`} stroke="#8a6a24" strokeWidth={0.16} />
        <path d={`M${cx - 3.05} ${ANTENNA_PIVOT.y - 2.7}h6.1`} stroke="#fff0c0" strokeWidth={0.14} opacity={0.8} />
        <rect x={cx - 2.4} y={7.6} width={4.8} height={ANTENNA_PIVOT.y - 2.7 - 7.6} rx={0.35} fill={url("rubber")} />
        <path d={`M${cx - 2.4} 8.8h4.8M${cx - 2.4} 9.95h4.8`} stroke="#050506" strokeWidth={0.28} />
        <path
          d={`M${cx - 2.3} 7.7L${cx - 2.1} 2.3A2.1 2.1 0 0 1 ${cx + 2.1} 2.3L${cx + 2.3} 7.7Z`}
          fill={url("rubber")}
        />
        <path d={`M${cx - 1.15} 7.2L${cx - 1.05} 2.4`} stroke="#fff" strokeOpacity={0.12} strokeWidth={0.5} strokeLinecap="round" />
      </g>
    </g>
  );
}

/**
 * Full-face racing helmet for the F1 project page. The LED matrix shows
 * through a smoked visor. Plain white shell with one thin stripe: generic,
 * no team colours.
 */
function Helmet({ url, ref }: { url: UrlFn; ref: (el: SVGGElement | null) => void }): ReactNode {
  const cx = VIEW_W / 2;
  const top = 7.2;
  const l = -1.8;
  const r = VIEW_W + 1.8;
  const bottom = MATRIX.y + MATRIX.size + 0.9;
  const px0 = MATRIX.x - 1.3;
  const px1 = MATRIX.x + MATRIX.size + 1.3;
  const py0 = MATRIX.y - 2.1;
  const py1 = MATRIX.y + MATRIX.size + 0.1;
  const outer = [
    `M${l + 1.8} ${bottom}`,
    `C${l + 0.1} ${bottom} ${l - 0.7} ${bottom - 7} ${l - 0.7} ${bottom - 17}`,
    `C${l - 0.7} ${top + 6.5} ${cx - 12.5} ${top} ${cx} ${top}`,
    `C${cx + 12.5} ${top} ${r + 0.7} ${top + 6.5} ${r + 0.7} ${bottom - 17}`,
    `C${r + 0.7} ${bottom - 7} ${r - 0.1} ${bottom} ${r - 1.8} ${bottom}`,
    "Z",
  ].join("");
  // Eye port: wide radius at the top like a visor, tight at the bottom.
  const port = [
    `M${px0} ${py1 - 1}`,
    `V${py0 + 5}`,
    `Q${px0} ${py0} ${px0 + 5} ${py0}`,
    `H${px1 - 5}`,
    `Q${px1} ${py0} ${px1} ${py0 + 5}`,
    `V${py1 - 1}`,
    `Q${px1} ${py1} ${px1 - 1} ${py1}`,
    `H${px0 + 1}`,
    `Q${px0} ${py1} ${px0} ${py1 - 1}`,
    "Z",
  ].join("");
  return (
    <g ref={ref}>
      <path d={outer} transform="translate(0.6 1)" fill="#000" opacity={0.4} filter={url("soft")} />
      <path d={`${outer}${port}`} fillRule="evenodd" fill={url("shell")} />
      <path d={`${outer}${port}`} fillRule="evenodd" fill={url("shellLight")} />
      <path d={`M${cx - 0.6} ${top + 0.05}h1.2V${py0 - 0.55}h-1.2z`} fill="#ff5a1f" />
      <path
        d={`M${l - 0.3} ${bottom - 17}C${l - 0.3} ${top + 6.9} ${cx - 12.2} ${top + 0.45} ${cx} ${top + 0.45}`}
        fill="none"
        stroke="#fff"
        strokeOpacity={0.6}
        strokeWidth={0.32}
      />
      <g fill="#2b2d31">
        <rect x={cx - 10.6} y={top + 2.7} width={4.4} height={0.9} rx={0.45} />
        <rect x={cx + 6.2} y={top + 2.7} width={4.4} height={0.9} rx={0.45} />
      </g>
      <path d={`M${l + 1.8} ${bottom - 0.35}H${r - 1.8}`} stroke="#17181b" strokeWidth={0.7} strokeLinecap="round" />
      {/* Smoked visor over the LED face, with a soft reflection */}
      <path d={port} fill={url("visor")} />
      <path d={port} fill={url("visorGlint")} />
      <path d={port} fill="none" stroke="#121315" strokeWidth={0.9} />
      {[px0 - 1.25, px1 + 1.25].map((x) => (
        <g key={x}>
          <circle cx={x} cy={MATRIX.y + 9} r={1.15} fill="#26282c" />
          <circle cx={x - 0.25} cy={MATRIX.y + 8.75} r={0.4} fill="#6b7077" />
        </g>
      ))}
      <ellipse cx={ANTENNA.cx} cy={ANTENNA_PIVOT.y + 0.15} rx={3.7} ry={0.85} fill="#141517" />
    </g>
  );
}
