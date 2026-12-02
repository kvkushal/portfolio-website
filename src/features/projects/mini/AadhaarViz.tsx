"use client";

import { useMemo, useRef } from "react";
import { VizFrame } from "./Frame";
import { useLoop } from "./loop";
import { blend, buildDistrictGrid, CLASS_MIX, classColor, deiShade, DISTRICT_CLASSES } from "./aadhaar-grid";
import { easeInOut, span } from "./math";

/**
 * P5 Aadhaar N.E.X.U.S: a scan scores each district cell on the Digital
 * Equity Index (grey, brighter is better), a second pass places every
 * district in one of the four classes, and volatile districts get a ring.
 * Scores are illustrative; classes, scale and threshold are the project's.
 */

const COLS = 26;
const ROWS = 14;
const CELL = 10;
const GAP = 2;
const LOOP = 11.5;
const NEUTRAL = "#16191d";

export function DistrictGrid({
  cols,
  rows,
  seed,
  className,
  active,
  stillAt,
  loop,
}: {
  cols: number;
  rows: number;
  seed: number;
  className?: string;
  active?: boolean;
  stillAt: number;
  loop: number;
}) {
  const districts = useMemo(() => buildDistrictGrid(cols, rows, seed), [cols, rows, seed]);
  const root = useRef<SVGSVGElement>(null);
  const cells = useRef<(SVGRectElement | null)[]>([]);
  const rings = useRef<(SVGCircleElement | null)[]>([]);
  const scan = useRef<SVGLineElement>(null);
  const lastPhase = useRef("");

  const width = cols * (CELL + GAP) - GAP;
  const height = rows * (CELL + GAP) - GAP;

  const frame = (time: number) => {
    const t = time % loop;
    const scored = span(t, 0.3, 3.2);
    const classified = span(t, 3.5, 5.7);
    const flagged = span(t, 5.8, 6.4);
    const fadeOut = span(t, loop - 1.1, loop - 0.2);
    const holding = t > 6.5 && t < loop - 1.1;
    const phase = holding ? "hold" : "";
    if (phase === "hold" && lastPhase.current === "hold") return;
    lastPhase.current = phase;

    districts.forEach((d, i) => {
      const el = cells.current[i];
      if (!el) return;
      const x = (d.col + 0.5) / cols;
      const y = (d.row + 0.5) / rows;
      const s = span(scored, x - 0.04, x + 0.02);
      const c = span(classified, (x + y) / 2 - 0.08, (x + y) / 2 + 0.04);
      let color = s > 0 ? blend(NEUTRAL, deiShade(d.dei), easeInOut(s)) : NEUTRAL;
      if (c > 0) color = blend(deiShade(d.dei), classColor(d.cls), easeInOut(c) * CLASS_MIX);
      if (fadeOut > 0) color = blend(color, NEUTRAL, fadeOut);
      el.setAttribute("fill", color);
      const ring = rings.current[i];
      if (ring) ring.setAttribute("opacity", (flagged * (1 - fadeOut)).toFixed(3));
    });
    if (scan.current) {
      const on = scored > 0 && scored < 1;
      scan.current.setAttribute("opacity", on ? "0.9" : "0");
      const x = scored * width;
      scan.current.setAttribute("x1", x.toFixed(1));
      scan.current.setAttribute("x2", x.toFixed(1));
    }
  };

  useLoop(root, frame, { active, stillAt });

  return (
    <svg ref={root} viewBox={`-2 -2 ${width + 4} ${height + 4}`} className={className} aria-hidden="true">
      {districts.map((d, i) => (
        <rect
          key={i}
          ref={(el) => void (cells.current[i] = el)}
          x={d.col * (CELL + GAP)}
          y={d.row * (CELL + GAP)}
          width={CELL}
          height={CELL}
          rx={1.5}
          fill={blend(deiShade(d.dei), classColor(d.cls), CLASS_MIX)}
        />
      ))}
      {districts.map((d, i) =>
        d.volatile ? (
          <circle
            key={`v${i}`}
            ref={(el) => void (rings.current[i] = el)}
            cx={d.col * (CELL + GAP) + CELL / 2}
            cy={d.row * (CELL + GAP) + CELL / 2}
            r={CELL / 2 - 1.5}
            fill="none"
            stroke="var(--color-paper)"
            strokeWidth={1.4}
          />
        ) : null,
      )}
      <line ref={scan} x1={0} x2={0} y1={-2} y2={height + 2} stroke="var(--color-signal)" strokeWidth={1.5} opacity={0} />
    </svg>
  );
}

export function AadhaarViz({ active, className }: { active?: boolean; className?: string }) {
  return (
    <VizFrame
      className={className}
      title="Digital Equity Index · districts"
      tag="Illustrative"
      description="A grid of districts is scored on the Digital Equity Index from 0 to 1, then each district is classed Healthy, Access Stress, Update Burden or Stability Risk, and districts with monthly variance above 0.45 are ringed as volatile. Scores are illustrative."
      footer={
        <>
          <span className="flex flex-wrap gap-x-3 gap-y-1">
            {DISTRICT_CLASSES.map((c) => (
              <span key={c.id} className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-[1px]" style={{ background: blend("#8a9099", c.color, CLASS_MIX + 0.2) }} />
                {c.label}
              </span>
            ))}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full border border-paper" />
            Variance &gt; 0.45
          </span>
        </>
      }
    >
      <div className="absolute inset-0 grid place-items-center px-4 py-3">
        <DistrictGrid cols={COLS} rows={ROWS} seed={5} loop={LOOP} active={active} stillAt={8} className="h-full max-h-full w-full" />
      </div>
    </VizFrame>
  );
}
