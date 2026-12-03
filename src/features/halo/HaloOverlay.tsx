"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Vector3, type Camera } from "three";
import { cn } from "@/lib/utils";
import { AIRTIME, CHANNEL_BUSY, HOP_LABELS } from "./journey";
import { layoutCallouts, type CalloutBox, type CalloutInput, type LayoutOptions, type Rect as LayoutRect } from "./labelLayout";
import type { HaloNodeKey } from "./parts";
import type { RigModel } from "./rigModel";
import { HOPS, type HaloFrame, type HopName } from "./timeline";

/** Per-frame values the rig hands to the overlay. */
export interface RigRuntime {
  frame: HaloFrame;
  /** 0..1 visibility of callouts per node (already includes reduced-motion rules). */
  callouts: Record<HaloNodeKey, number>;
  hopLabel: Record<HopName, number>;
  /** World-space anchors for the hop labels and the airtime readout. */
  hopAnchors: Record<HopName, Vector3>;
  readoutAnchor: Vector3;
  readout: number;
  readoutOpacity: number;
}

const tmp = new Vector3();

/** Below this canvas width callouts drop their second line and sit closer to their parts. */
const COMPACT_WIDTH = 560;
const WIDE_LAYOUT = { reach: 34, lift: 26, gap: 6, margin: 12 };
const COMPACT_LAYOUT = { reach: 16, lift: 14, gap: 4, margin: 8 };
/** Bar lengths in the airtime readout, in the order the bars render. */
const BAR_VALUES = [...AIRTIME.rows.map((r) => r.value / AIRTIME.max), ...CHANNEL_BUSY.rows.map((r) => r.value / CHANNEL_BUSY.max)];

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** How often the overlay panels are measured for the callouts to avoid, ms. */
const OBSTACLE_EVERY_MS = 250;

function shown(el: Element): boolean {
  for (let e: Element | null = el; e; e = e.parentElement) {
    const cs = getComputedStyle(e);
    if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) < 0.05) return false;
  }
  return true;
}

/**
 * Screen areas the part callouts keep off, in canvas pixels: anything marked
 * data-callout-avoid, the timing tower, and on the home page the HALO
 * chapter's copy (as one block) and each of its cards.
 */
function measureObstacles(canvas: HTMLCanvasElement, out: LayoutRect[]): void {
  out.length = 0;
  const c = canvas.getBoundingClientRect();
  const push = (left: number, top: number, right: number, bottom: number) => {
    if (right - left < 1 || bottom - top < 1 || right < c.left || left > c.right || bottom < c.top || top > c.bottom) return;
    out.push({ x: left - c.left, y: top - c.top, w: right - left, h: bottom - top });
  };
  const pushEl = (el: Element) => {
    if (!shown(el)) return;
    const r = el.getBoundingClientRect();
    push(r.left, r.top, r.right, r.bottom);
  };
  document.querySelectorAll("[data-callout-avoid], .kv-tower").forEach(pushEl);
  const section = document.getElementById("chapter-halo");
  if (!section) return;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  section.querySelectorAll("h2, p, a, button").forEach((el) => {
    if (el.closest("aside") || !shown(el)) return;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return;
    x0 = Math.min(x0, r.left);
    y0 = Math.min(y0, r.top);
    x1 = Math.max(x1, r.right);
    y1 = Math.max(y1, r.bottom);
  });
  if (x1 > x0) push(x0, y0, x1, y1);
  section.querySelectorAll("aside > *").forEach(pushEl);
}

function project(world: Vector3, camera: Camera, w: number, h: number, out: { x: number; y: number; front: boolean }) {
  tmp.copy(world).project(camera);
  out.x = (tmp.x * 0.5 + 0.5) * w;
  out.y = (-tmp.y * 0.5 + 0.5) * h;
  out.front = tmp.z < 1 && tmp.z > -1;
  return out;
}

/**
 * A ref that keeps its element when React detaches it. CanvasDom unmounts a
 * replaced root after the new one has rendered (Strict Mode mounts effects
 * twice in development), and that late detach would otherwise clear refs the
 * new root already filled.
 */
function keep<T>(ref: { current: T | null }) {
  return (el: T | null) => {
    if (el) ref.current = el;
  };
}

/**
 * Renders DOM next to the canvas (its parent element), outside the R3F tree.
 * The root is unmounted after the current commit: unmounting a React root
 * synchronously while another root renders makes React warn.
 */
function CanvasDom({ children }: { children: ReactNode }) {
  const gl = useThree((s) => s.gl);
  const root = useRef<Root | null>(null);
  useLayoutEffect(() => {
    const parent = gl.domElement.parentElement;
    if (!parent) return;
    const el = document.createElement("div");
    el.style.cssText = "position:absolute;inset:0;pointer-events:none;overflow:hidden;z-index:2";
    parent.appendChild(el);
    const r = createRoot(el);
    root.current = r;
    return () => {
      if (root.current === r) root.current = null;
      setTimeout(() => {
        r.unmount();
        el.remove();
      }, 0);
    };
  }, [gl]);
  useLayoutEffect(() => {
    root.current?.render(children);
  });
  return null;
}

export function HaloOverlay({ rig, runtime }: { rig: RigModel; runtime: RefObject<RigRuntime | null> }) {
  const { size, camera, gl } = useThree();
  const labelEls = useRef<(HTMLDivElement | null)[]>([]);
  const lineEls = useRef<(SVGLineElement | null)[]>([]);
  const dotEls = useRef<(SVGCircleElement | null)[]>([]);
  const hopEls = useRef<Partial<Record<HopName, HTMLDivElement | null>>>({});
  const readoutEl = useRef<HTMLDivElement | null>(null);
  const barEls = useRef<(HTMLSpanElement | null)[]>([]);
  const rootEl = useRef<HTMLDivElement | null>(null);
  const sizes = useRef<{ w: number; h: number }[]>([]);
  const items = useRef<CalloutInput[]>([]);
  const boxes = useRef<CalloutBox[]>([]);
  // what is on screen: positions glide to the layout's, labels fade when they give way
  const drawn = useRef<{ x: number; y: number; fade: number }[]>([]);
  const obstacles = useRef<LayoutRect[]>([]);
  const obstaclesAt = useRef(-Infinity);
  const scratch = useRef({ x: 0, y: 0, front: true });
  const world = useRef(new Vector3());
  const compactRef = useRef<boolean | null>(null);
  const layoutOpts = useRef<LayoutOptions>({ width: 1, height: 1, ...WIDE_LAYOUT });
  const hopSizes = useRef<Partial<Record<HopName, { w: number; h: number }>>>({});
  const hopOrder = useRef<HopName[]>([...HOPS]);
  const hopHide = useRef<Record<HopName, number>>({ espnow: 0, lora: 0, handoff: 0 });
  const placed = useRef<Rect[]>(HOPS.map(() => ({ x: 0, y: 0, w: 0, h: 0 })));
  const readoutSize = useRef<{ w: number; h: number } | null>(null);

  const callouts = rig.callouts;

  // sizes are measured once and cached; web fonts arriving late change them
  useEffect(() => {
    let live = true;
    void document.fonts.ready.then(() => {
      if (!live) return;
      sizes.current.length = 0;
      hopSizes.current = {};
      readoutSize.current = null;
    });
    return () => {
      live = false;
    };
  }, []);

  useFrame((_, dt) => {
    const rt = runtime.current;
    const root = rootEl.current;
    if (!rt || !root || !root.isConnected) return;
    const W = size.width;
    const H = size.height;
    const anyCallout = callouts.some((c) => rt.callouts[c.node] > 0.01);
    const anyHop = HOPS.some((h) => rt.hopLabel[h] > 0.01) || rt.readoutOpacity > 0.01;
    root.style.visibility = anyCallout || anyHop ? "visible" : "hidden";
    if (!anyCallout && !anyHop) return;

    const compact = W < COMPACT_WIDTH;
    if (compact !== compactRef.current) {
      compactRef.current = compact;
      root.dataset.compact = String(compact);
      Object.assign(layoutOpts.current, compact ? COMPACT_LAYOUT : WIDE_LAYOUT);
      // label sizes change with the mode, measure again
      sizes.current.length = 0;
      hopSizes.current = {};
      readoutSize.current = null;
    }
    layoutOpts.current.width = W;
    layoutOpts.current.height = H;

    // ---- part callouts
    const list = items.current;
    list.length = callouts.length;
    const centres: Record<HaloNodeKey, { sum: number; n: number }> = {
      arm: { sum: 0, n: 0 },
      chest: { sum: 0, n: 0 },
      gateway: { sum: 0, n: 0 },
    };
    for (let i = 0; i < callouts.length; i++) {
      const c = callouts[i];
      const el = labelEls.current[i];
      if (el && !sizes.current[i]?.w) sizes.current[i] = { w: el.offsetWidth, h: el.offsetHeight };
      c.object.localToWorld(world.current.copy(c.anchor));
      const s = project(world.current, camera, W, H, scratch.current);
      const sz = sizes.current[i] ?? { w: 150, h: 34 };
      list[i] = { ax: s.x, ay: s.y, cx: 0, w: sz.w, h: sz.h, visible: s.front && rt.callouts[c.node] > 0.01, rank: c.meta?.rank ?? 0, avoid: s.front };
      centres[c.node].sum += s.x;
      centres[c.node].n += 1;
    }
    for (let i = 0; i < callouts.length; i++) {
      const cn_ = centres[callouts[i].node];
      list[i].cx = cn_.n ? cn_.sum / cn_.n : W / 2;
    }
    const now = performance.now();
    if (anyCallout && now - obstaclesAt.current > OBSTACLE_EVERY_MS) {
      obstaclesAt.current = now;
      measureObstacles(gl.domElement, obstacles.current);
    }
    layoutOpts.current.obstacles = obstacles.current;
    layoutOpts.current.leaderY = compact ? undefined : 11;
    layoutCallouts(list, layoutOpts.current, boxes.current);
    const glide = 1 - Math.exp(-dt * 14);
    const fadeRate = 1 - Math.exp(-dt * 10);
    for (let i = 0; i < callouts.length; i++) {
      const el = labelEls.current[i];
      const line = lineEls.current[i];
      const dot = dotEls.current[i];
      const it = list[i];
      const b = boxes.current[i];
      const d = (drawn.current[i] ??= { x: b.x, y: b.y, fade: 0 });
      const on = it.visible && !b.hidden;
      // a label coming back starts where the layout puts it; one on screen glides there
      if (on && d.fade < 0.02) {
        d.x = b.x;
        d.y = b.y;
      } else if (on) {
        d.x += (b.x - d.x) * glide;
        d.y += (b.y - d.y) * glide;
      }
      d.fade += ((on ? 1 : 0) - d.fade) * fadeRate;
      const o = it.visible ? rt.callouts[callouts[i].node] * d.fade : 0;
      if (el) {
        el.style.opacity = String(o);
        el.style.transform = `translate3d(${d.x.toFixed(1)}px, ${d.y.toFixed(1)}px, 0)`;
        el.dataset.side = b.side < 0 ? "left" : "right";
      }
      if (line && dot) {
        const ex = b.side < 0 ? d.x + it.w + 4 : d.x - 4;
        const ey = d.y + (compact ? it.h / 2 : 11);
        line.setAttribute("x1", it.ax.toFixed(1));
        line.setAttribute("y1", it.ay.toFixed(1));
        line.setAttribute("x2", ex.toFixed(1));
        line.setAttribute("y2", ey.toFixed(1));
        line.style.opacity = String(o * 0.9);
        dot.setAttribute("cx", it.ax.toFixed(1));
        dot.setAttribute("cy", it.ay.toFixed(1));
        dot.style.opacity = String(o);
      }
    }

    // ---- hop labels, strongest first; a weaker label that would cover one already
    // placed fades out (on small or distant framings the nodes sit close together)
    const order = hopOrder.current;
    for (let i = 1; i < order.length; i++) {
      const h = order[i];
      let j = i - 1;
      while (j >= 0 && rt.hopLabel[order[j]] < rt.hopLabel[h]) {
        order[j + 1] = order[j];
        j--;
      }
      order[j + 1] = h;
    }
    const ease = Math.min(1, dt * 12);
    let nPlaced = 0;
    for (const h of order) {
      const el = hopEls.current[h];
      if (!el) continue;
      const base = rt.hopLabel[h];
      if (base <= 0.01) {
        hopHide.current[h] = 0;
        el.style.opacity = "0";
        continue;
      }
      let sz = hopSizes.current[h];
      if (!sz) sz = hopSizes.current[h] = { w: el.offsetWidth, h: el.offsetHeight };
      const s = project(rt.hopAnchors[h], camera, W, H, scratch.current);
      const x = Math.min(Math.max(s.x - sz.w / 2, 12), W - 12 - sz.w);
      const y = Math.min(Math.max(s.y - sz.h - 14, 12), H - 12 - sz.h);
      let hit = !s.front;
      for (let k = 0; k < nPlaced && !hit; k++) {
        const r = placed.current[k];
        hit = x < r.x + r.w + 6 && r.x < x + sz.w + 6 && y < r.y + r.h + 6 && r.y < y + sz.h + 6;
      }
      if (!hit) {
        const r = placed.current[nPlaced++];
        r.x = x;
        r.y = y;
        r.w = sz.w;
        r.h = sz.h;
      }
      hopHide.current[h] += ((hit ? 1 : 0) - hopHide.current[h]) * ease;
      el.style.opacity = String(base * (1 - hopHide.current[h]));
      el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
    }

    // ---- airtime readout
    const ro = readoutEl.current;
    if (ro) {
      ro.style.opacity = String(rt.readoutOpacity);
      if (rt.readoutOpacity > 0.01) {
        // above and to the right of the LoRa link's apex, clear of the hop labels
        let rs = readoutSize.current;
        if (!rs) rs = readoutSize.current = { w: ro.offsetWidth, h: ro.offsetHeight };
        const s = project(rt.readoutAnchor, camera, W, H, scratch.current);
        const x = Math.min(Math.max(s.x + 36, 12), W - 12 - rs.w);
        const y = Math.min(Math.max(s.y - rs.h - 70, 12), H - 12 - rs.h);
        ro.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
        for (let i = 0; i < BAR_VALUES.length; i++) {
          const bar = barEls.current[i];
          if (bar) bar.style.transform = `scaleX(${(BAR_VALUES[i] * rt.readout).toFixed(4)})`;
        }
      }
    }
  }, -1);

  return (
    <CanvasDom>
      <div ref={keep(rootEl)} className="group pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true" style={{ visibility: "hidden" }}>
        <svg className="absolute inset-0 h-full w-full overflow-visible">
          {callouts.map((c, i) => (
            <g key={c.id}>
              <line
                ref={(el) => {
                  if (el) lineEls.current[i] = el;
                }}
                className="stroke-ash"
                strokeWidth={1}
                style={{ opacity: 0 }}
              />
              <circle
                ref={(el) => {
                  if (el) dotEls.current[i] = el;
                }}
                r={2.5}
                className="fill-paper"
                style={{ opacity: 0 }}
              />
            </g>
          ))}
        </svg>
        {callouts.map((c, i) => (
          <div
            key={c.id}
            ref={(el) => {
              if (el) labelEls.current[i] = el;
            }}
            className="absolute left-0 top-0 whitespace-nowrap rounded-xs bg-night/70 px-1.5 py-1 data-[side=left]:text-right"
            style={{ opacity: 0, willChange: "transform, opacity" }}
          >
            <p className="label text-paper">{c.meta?.label}</p>
            <p className="mt-0.5 font-sans text-[12px] leading-tight text-mist group-data-[compact=true]:hidden">{c.meta?.role}</p>
          </div>
        ))}
        {HOPS.map((h) => (
          <div
            key={h}
            ref={(el) => {
              if (el) hopEls.current[h] = el;
            }}
            className="absolute left-0 top-0 whitespace-nowrap rounded-xs border border-rule-strong bg-night/80 px-2 py-1.5"
            style={{ opacity: 0, willChange: "transform, opacity" }}
          >
            <p className="label text-signal">{HOP_LABELS[h].title}</p>
            <p className="tabular mt-0.5 font-mono text-[12px] leading-tight text-paper">{HOP_LABELS[h].detail}</p>
          </div>
        ))}
        <div
          ref={keep(readoutEl)}
          className="absolute left-0 top-0 w-[244px] rounded-xs border border-rule-strong bg-night/85 px-3 py-2.5 group-data-[compact=true]:w-[236px] group-data-[compact=true]:px-2.5 group-data-[compact=true]:py-2"
          style={{ opacity: 0, willChange: "transform, opacity" }}
        >
          {[AIRTIME, CHANNEL_BUSY].map((group, g) => (
            <div key={group.title} className={cn(g > 0 && "mt-2.5")}>
              <p className="label text-mist">{group.title}</p>
              {group.rows.map((row, r) => (
                <div key={row.label} className="mt-1.5 grid grid-cols-[52px_1fr_64px] items-center gap-2">
                  <span className="font-mono text-[11px] text-ash">{row.label}</span>
                  <span className="relative h-[5px] overflow-hidden rounded-xs bg-panel-2">
                    <span
                      ref={(el) => {
                        if (el) barEls.current[g * 2 + r] = el;
                      }}
                      className={cn("absolute inset-0 origin-left", r === 0 ? "bg-ash" : "bg-signal")}
                      style={{ transform: "scaleX(0)" }}
                    />
                  </span>
                  <span className="tabular text-right font-mono text-[12px] text-paper">
                    {row.display} {row.unit}
                  </span>
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </CanvasDom>
  );
}
