"use client";

import { useRef } from "react";
import { VizFrame } from "./Frame";
import { useLoop } from "./loop";
import { easeInOut, span } from "./math";

/**
 * P7 PlantasticCare: a leaf draws itself the way the plant library's cards
 * build up, stem and midrib first, then the blade and its veins, and the
 * library's six filters line up beside it.
 */

const FILTERS = ["Maintenance", "Sunlight", "Climate", "Soil", "Toxicity", "Watering"] as const;
const LOOP = 8.8;

const STEM = "M100 178 C100 186 98 194 93 201";
const MIDRIB = "M100 178 C100 140 101 82 100 22";
const LEFT = "M100 178 C78 168 47 141 45 105 C43 70 66 41 100 16";
const RIGHT = "M100 178 C123 167 156 141 155 106 C157 72 135 42 100 16";
/** The blade as one closed shape: left side up to the tip, right side back down. */
const BLADE = "M100 178 C78 168 47 141 45 105 C43 70 66 41 100 16 C135 42 157 72 155 106 C156 141 123 167 100 178 Z";
const VEINS = [
  "M100 152 Q79 148 61 133",
  "M100 140 Q122 136 140 124",
  "M100 127 Q76 121 53 104",
  "M100 115 Q125 110 149 96",
  "M100 102 Q78 95 55 79",
  "M100 91 Q124 85 147 71",
  "M100 79 Q83 71 66 55",
  "M100 69 Q119 62 135 48",
  "M100 57 Q90 49 82 37",
  "M100 48 Q109 41 117 32",
];

/** Draw windows (s) for each stroke, in loop time. */
const WINDOWS = {
  stem: [0.2, 0.6],
  midrib: [0.5, 1.4],
  sides: [0.9, 2.3],
  veins: VEINS.map((_, i) => [1.7 + i * 0.12, 2.3 + i * 0.12] as const),
  fill: [2.6, 3.4],
} as const;

export function PlantViz({ active, className }: { active?: boolean; className?: string }) {
  const root = useRef<HTMLDivElement>(null);
  const strokes = useRef<Record<string, SVGPathElement | null>>({});
  const veins = useRef<(SVGPathElement | null)[]>([]);
  const fill = useRef<SVGPathElement>(null);
  const tip = useRef<SVGCircleElement>(null);
  const tags = useRef<(HTMLLIElement | null)[]>([]);
  const body = useRef<HTMLDivElement>(null);

  const draw = (el: SVGPathElement | null | undefined, p: number) => {
    if (el) el.style.strokeDashoffset = (1 - p).toFixed(4);
  };

  const frame = (time: number) => {
    const t = time % LOOP;
    const sides = easeInOut(span(t, ...WINDOWS.sides));
    draw(strokes.current.stem, easeInOut(span(t, ...WINDOWS.stem)));
    draw(strokes.current.midrib, easeInOut(span(t, ...WINDOWS.midrib)));
    draw(strokes.current.left, sides);
    draw(strokes.current.right, sides);
    VEINS.forEach((_, i) => draw(veins.current[i], easeInOut(span(t, ...WINDOWS.veins[i]))));
    if (fill.current) fill.current.style.opacity = (0.06 * span(t, ...WINDOWS.fill)).toFixed(3);

    const right = strokes.current.right;
    if (tip.current && right) {
      const drawing = sides > 0 && sides < 1;
      tip.current.setAttribute("opacity", drawing ? "1" : "0");
      if (drawing) {
        const pt = right.getPointAtLength(right.getTotalLength() * sides);
        tip.current.setAttribute("cx", pt.x.toFixed(2));
        tip.current.setAttribute("cy", pt.y.toFixed(2));
      }
    }
    FILTERS.forEach((_, i) => {
      const el = tags.current[i];
      if (!el) return;
      const p = span(t, 3.0 + i * 0.14, 3.4 + i * 0.14);
      el.style.opacity = p.toFixed(3);
      el.style.transform = `translateX(${((1 - p) * -6).toFixed(2)}px)`;
    });
    if (body.current) body.current.style.opacity = (1 - span(t, LOOP - 0.7, LOOP - 0.1)).toFixed(3);
  };

  useLoop(root, frame, { active, stillAt: 6 });

  const stroke = {
    fill: "none",
    stroke: "var(--color-paper)",
    strokeLinecap: "round" as const,
    pathLength: 1,
    strokeDasharray: "1 1",
  };

  return (
    <VizFrame
      className={className}
      title="Plant library · 40+ plants"
      description="A leaf draws itself, stem and midrib first, then the blade and veins, and the PlantasticCare library's six filters appear beside it: maintenance, sunlight, climate, soil, toxicity and watering."
      footer={
        <>
          <span>6 filters · search as you type</span>
          <span>Installable PWA</span>
        </>
      }
    >
      <div ref={root} className="absolute inset-0">
        <div ref={body} className="grid h-full grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] items-center gap-2 px-4 py-3">
          <svg viewBox="30 8 140 198" className="h-full max-h-full w-full" aria-hidden="true">
            <path ref={fill} d={BLADE} fill="var(--color-paper)" opacity={0.06} />
            <path ref={(el) => void (strokes.current.stem = el)} d={STEM} strokeWidth={1.6} {...stroke} strokeDashoffset={0} />
            <path ref={(el) => void (strokes.current.midrib = el)} d={MIDRIB} strokeWidth={1.4} {...stroke} strokeDashoffset={0} />
            <path ref={(el) => void (strokes.current.left = el)} d={LEFT} strokeWidth={1.6} {...stroke} strokeDashoffset={0} />
            <path ref={(el) => void (strokes.current.right = el)} d={RIGHT} strokeWidth={1.6} {...stroke} strokeDashoffset={0} />
            {VEINS.map((d, i) => (
              <path
                key={d}
                ref={(el) => void (veins.current[i] = el)}
                d={d}
                strokeWidth={1}
                {...stroke}
                stroke="var(--color-mist)"
                strokeDashoffset={0}
              />
            ))}
            <circle ref={tip} r={2.6} fill="var(--color-signal)" opacity={0} />
          </svg>
          <ul className="flex flex-col gap-1.5">
            {FILTERS.map((f, i) => (
              <li
                key={f}
                ref={(el) => void (tags.current[i] = el)}
                className="label w-fit rounded-xs border border-rule-strong px-2 py-1 text-mist"
              >
                {f}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </VizFrame>
  );
}
