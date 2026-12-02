"use client";

import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import type { Diagram, DiagramNodeKind } from "@/content/types";
import { gsap, ScrollTrigger } from "@/lib/motion/gsap";
import { cn } from "@/lib/utils";
import { buildRoute, type Pt, type Route } from "./geometry";
import {
  columnCount,
  edgeKey,
  edgesInOrder,
  gridOf,
  H,
  layoutHorizontal,
  layoutVertical,
  lineage,
  V_WIDTHS,
  type DiagramLayout,
  type Direction,
  type LaidOutEdge,
  type LaidOutNode,
} from "./layout";
import { variantClasses } from "./variants";
import "../projects.css";

/**
 * A project's architecture as SVG. Three layouts are rendered and CSS
 * container queries show the one that fits: horizontal when its smallest text
 * stays at 12 px or more, vertical otherwise. Everything is readable without
 * JavaScript. With motion allowed, scrolling through the figure traces the
 * data path from the first column to the last, then packets hop along the
 * live edges. Hovering a node or an edge, or a hop in the list, keeps only
 * the path through it lit.
 */

const CORNER = 8;
const HOP_SECONDS = 0.95;
const PAUSE_SECONDS = 0.7;

const KIND_LABEL: Record<DiagramNodeKind, string> = {
  device: "Device",
  radio: "Radio",
  service: "Service",
  store: "Data store",
  ui: "Interface",
  model: "Model",
  external: "External",
  person: "Person",
};

type Variant = "h" | "vw" | "vn";
type Target = { node: string } | { edge: string };

export interface FlowDiagramProps {
  diagram: Diagram;
  /** Accessible name for the figure, e.g. "HALO data path". */
  label: string;
  className?: string;
  /** Scroll-scrub the trace. Off for previews that show the final state. */
  scrub?: boolean;
}

function arrowPath(end: Pt, dir: Direction, size = 7): string {
  const half = size * 0.5;
  const { x, y } = end;
  switch (dir) {
    case "right":
      return `M${x} ${y}L${x - size} ${y - half}L${x - size} ${y + half}Z`;
    case "left":
      return `M${x} ${y}L${x + size} ${y - half}L${x + size} ${y + half}Z`;
    case "down":
      return `M${x} ${y}L${x - half} ${y - size}L${x + half} ${y - size}Z`;
    case "up":
      return `M${x} ${y}L${x - half} ${y + size}L${x + half} ${y + size}Z`;
  }
}

function NodeShape({ kind, w, h }: { kind: DiagramNodeKind; w: number; h: number }) {
  switch (kind) {
    case "store": {
      const e = 5;
      return (
        <>
          <path
            className="node-box"
            d={`M0 ${e}A${w / 2} ${e} 0 0 1 ${w} ${e}V${h - e}A${w / 2} ${e} 0 0 1 0 ${h - e}Z`}
          />
          <path className="node-detail" d={`M0 ${e}A${w / 2} ${e} 0 0 0 ${w} ${e}`} />
        </>
      );
    }
    case "model": {
      const c = 7;
      return <path className="node-box" d={`M${c} 0H${w - c}L${w} ${c}V${h - c}L${w - c} ${h}H${c}L0 ${h - c}V${c}Z`} />;
    }
    case "external":
      return <rect className="node-box" width={w} height={h} rx={4} strokeDasharray="3 3" />;
    case "device": {
      const pins = [10, 16, 22, w - 22, w - 16, w - 10];
      return (
        <>
          <rect className="node-box" width={w} height={h} rx={3} />
          <path className="node-detail" d={pins.map((x) => `M${x} 0V-3.5M${x} ${h}V${h + 3.5}`).join("")} />
        </>
      );
    }
    case "radio":
      return (
        <>
          <rect className="node-box" width={w} height={h} rx={3} />
          <path className="node-detail" d={`M${w - 16} 0V-11`} />
          <circle className="node-detail" cx={w - 16} cy={-12.5} r={1.6} />
        </>
      );
    case "ui":
      return (
        <>
          <rect className="node-box" width={w} height={h} rx={4} />
          <path className="node-detail" d={`M0 6.5H${w}`} />
        </>
      );
    case "person":
      return <rect className="node-box" width={w} height={h} rx={10} />;
    default:
      return <rect className="node-box" width={w} height={h} rx={4} />;
  }
}

function NodeView({
  node,
  layout,
  state,
  onEnter,
  onLeave,
  onToggle,
}: {
  node: LaidOutNode;
  layout: DiagramLayout;
  state: "on" | "dim" | "none";
  onEnter: () => void;
  onLeave: () => void;
  onToggle: () => void;
}) {
  const { type } = layout;
  const lift = node.kind === "store" ? 3 : node.kind === "ui" ? 2 : 0;
  const subTop = node.padY + lift + node.titleLines.length * type.titleLine + 3;
  return (
    <g
      className="node"
      data-node={node.id}
      data-lit="1"
      data-on={state === "on" ? "1" : undefined}
      data-dim={state === "dim" ? "1" : undefined}
      transform={`translate(${node.x} ${node.y})`}
      onPointerEnter={onEnter}
      onPointerLeave={onLeave}
      onClick={onToggle}
    >
      <NodeShape kind={node.kind} w={node.w} h={node.h} />
      <text className="node-title" fontSize={type.title}>
        {node.titleLines.map((line, i) => (
          <tspan key={i} x={node.padX} y={node.padY + lift + type.titleLine * (i + 0.74)}>
            {line}
          </tspan>
        ))}
      </text>
      {node.subLines.length > 0 ? (
        <text className="node-sub" fontSize={type.sub}>
          {node.subLines.map((line, i) => (
            <tspan key={i} x={node.padX} y={subTop + type.subLine * (i + 0.74)}>
              {line}
            </tspan>
          ))}
        </text>
      ) : null}
    </g>
  );
}

function EdgeView({
  edge,
  route,
  layout,
  state,
  onEnter,
  onLeave,
  onToggle,
}: {
  edge: LaidOutEdge;
  route: Route;
  layout: DiagramLayout;
  state: "on" | "dim" | "none";
  onEnter: () => void;
  onLeave: () => void;
  onToggle: () => void;
}) {
  const end = edge.points[edge.points.length - 1];
  const label = edge.label;
  return (
    <g
      className="edge"
      data-edge={edge.key}
      data-lit="1"
      data-dashed={edge.dashed ? "1" : undefined}
      data-on={state === "on" ? "1" : undefined}
      data-dim={state === "dim" ? "1" : undefined}
    >
      <path className="edge-base" d={route.d} strokeDasharray={edge.dashed ? "4 4" : undefined} />
      <path className="edge-lit" d={route.d} />
      <circle className="trace-head" r={3} opacity={0} />
      {edge.animated && !edge.dashed ? (
        <g className="packet" opacity={0}>
          <circle className="packet-halo" r={6.5} />
          <circle className="packet-core" r={2.8} />
        </g>
      ) : null}
      <path className="edge-arrow" d={arrowPath(end, edge.dir)} />
      {label ? (
        <g>
          {label.chip ? (
            <rect
              className="edge-chip"
              x={label.box.x}
              y={label.box.y}
              width={label.box.w}
              height={label.box.h}
              rx={2}
            />
          ) : null}
          <text className="edge-label" fontSize={layout.type.edge} textAnchor={label.align === "middle" ? "middle" : "start"}>
            {label.lines.map((line, i) => (
              <tspan key={i} x={label.x} y={label.y + i * layout.type.edgeLine}>
                {line}
              </tspan>
            ))}
          </text>
        </g>
      ) : null}
      <path
        className="edge-hit"
        d={route.d}
        onPointerEnter={onEnter}
        onPointerLeave={onLeave}
        onClick={onToggle}
      />
    </g>
  );
}

function DiagramSvg({
  layout,
  routes,
  variant,
  focus,
  setHover,
  togglePin,
}: {
  layout: DiagramLayout;
  routes: Map<string, Route>;
  variant: Variant;
  focus: { nodes: Set<string>; edges: Set<string> } | null;
  setHover: (t: Target | null) => void;
  togglePin: (t: Target) => void;
}) {
  const stateOf = (has: boolean): "on" | "dim" | "none" => (focus ? (has ? "on" : "dim") : "none");
  const maxScale = layout.orientation === "h" ? 1.12 : 1.25;
  return (
    <svg
      data-variant={variant}
      viewBox={`0 0 ${layout.width} ${layout.height}`}
      className="mx-auto block h-auto w-full font-mono select-none"
      style={{ maxWidth: Math.round(layout.width * maxScale) }}
      aria-hidden="true"
      focusable="false"
    >
      <g>
        {layout.edges.map((edge) => (
          <EdgeView
            key={edge.key}
            edge={edge}
            route={routes.get(edge.key)!}
            layout={layout}
            state={stateOf(focus?.edges.has(edge.key) ?? false)}
            onEnter={() => setHover({ edge: edge.key })}
            onLeave={() => setHover(null)}
            onToggle={() => togglePin({ edge: edge.key })}
          />
        ))}
      </g>
      <g>
        {layout.nodes.map((node) => (
          <NodeView
            key={node.id}
            node={node}
            layout={layout}
            state={stateOf(focus?.nodes.has(node.id) ?? false)}
            onEnter={() => setHover({ node: node.id })}
            onLeave={() => setHover(null)}
            onToggle={() => togglePin({ node: node.id })}
          />
        ))}
      </g>
    </svg>
  );
}

function LegendSwatch({ kind }: { kind: DiagramNodeKind }) {
  return (
    <svg viewBox="-2 -5 30 26" className="kv-flow h-[14px] w-[17px] shrink-0 overflow-visible" aria-hidden="true">
      <g className="node" data-lit="1">
        <NodeShape kind={kind} w={26} h={16} />
      </g>
    </svg>
  );
}

const noopSubscribe = () => () => {};

/** Non-breaking spaces so the hop list never splits "62 B" or "57 → 39" across lines. */
function keepTogether(text: string): string {
  return text
    .replace(/(\d) (B|KB|MB|s|ms|Hz|kHz|MHz|%|days)\b/g, "$1\u00a0$2")
    .replace(/ → /g, "\u00a0→\u00a0");
}

/** False on the server and during hydration, true once the client has taken over. */
function useHydrated(): boolean {
  return useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
}

const sameTarget = (a: Target | null, b: Target | null) =>
  !!a && !!b && ("node" in a ? "node" in b && a.node === b.node : "edge" in b && a.edge === b.edge);

/** Packet schedule shared by every layout: one hop per column, relayed left to right. */
function packetSchedule(diagram: Diagram) {
  const grid = new Map(diagram.nodes.map((n) => [n.id, gridOf(n)]));
  const maxCol = Math.max(...[...grid.values()].map((g) => g.col));
  const period = (maxCol + 1) * HOP_SECONDS + PAUSE_SECONDS;
  const windows = new Map<string, { start: number; duration: number }>();
  for (const e of diagram.edges) {
    const a = grid.get(e.from)!;
    const b = grid.get(e.to)!;
    const span = Math.max(0.5, b.col - a.col);
    windows.set(edgeKey(e), { start: a.col * HOP_SECONDS + (a.col === b.col ? 0.35 : 0), duration: span * HOP_SECONDS });
  }
  return { period, windows };
}

export function FlowDiagram({ diagram, label, className, scrub = true }: FlowDiagramProps) {
  const rootRef = useRef<HTMLElement>(null);
  const titleId = useId();
  const [hover, setHover] = useState<Target | null>(null);
  const [pinned, setPinned] = useState<Target | null>(null);

  const columns = columnCount(diagram);
  const classes = variantClasses(columns);
  const layouts = useMemo(
    () =>
      ({
        h: layoutHorizontal(diagram),
        vw: layoutVertical(diagram, V_WIDTHS.wide),
        vn: layoutVertical(diagram, V_WIDTHS.narrow),
      }) satisfies Record<Variant, DiagramLayout>,
    [diagram],
  );
  const routes = useMemo(() => {
    const out = {} as Record<Variant, Map<string, Route>>;
    for (const v of ["h", "vw", "vn"] as const) {
      out[v] = new Map(layouts[v].edges.map((e) => [e.key, buildRoute(e.points, CORNER)]));
    }
    return out;
  }, [layouts]);

  const active = hover ?? pinned;
  const focus = useMemo(() => (active ? lineage(diagram, active) : null), [active, diagram]);
  const labels = useMemo(() => new Map(diagram.nodes.map((n) => [n.id, n.label])), [diagram]);
  const hops = useMemo(() => edgesInOrder(diagram), [diagram]);
  const kinds = useMemo(() => [...new Set(diagram.nodes.map((n) => n.kind))], [diagram]);
  const hasDashed = diagram.edges.some((e) => e.dashed);
  // Packets only move with JavaScript, so their legend entry appears with them.
  const hasPackets = useHydrated() && diagram.edges.some((e) => e.animated !== false && !e.dashed);

  const togglePin = (target: Target) => setPinned((current) => (sameTarget(current, target) ? null : target));

  // Scroll trace and packets. Direct DOM writes; React does not re-render per frame.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (reduced.matches) return;

    const schedule = packetSchedule(diagram);
    const variants = (["h", "vw", "vn"] as const).map((v) => {
      const svg = root.querySelector<SVGSVGElement>(`svg[data-variant="${v}"]`);
      const layout = layouts[v];
      const edges = layout.edges.map((e) => {
        const group = svg?.querySelector<SVGGElement>(`[data-edge="${CSS.escape(e.key)}"]`) ?? null;
        const route = routes[v].get(e.key)!;
        const lit = group?.querySelector<SVGPathElement>(".edge-lit") ?? null;
        if (lit && !e.dashed) lit.style.strokeDasharray = `${route.length} ${route.length}`;
        return {
          e,
          route,
          group,
          lit,
          head: group?.querySelector<SVGCircleElement>(".trace-head") ?? null,
          packet: group?.querySelector<SVGGElement>(".packet") ?? null,
          window: schedule.windows.get(e.key)!,
        };
      });
      const nodes = layout.nodes.map((n) => ({
        n,
        el: svg?.querySelector<SVGGElement>(`[data-node="${CSS.escape(n.id)}"]`) ?? null,
      }));
      return { v, svg, edges, nodes };
    });

    let progress = scrub ? 0 : 1;
    const litEdges = new Set<string>();

    const applyTrace = (p: number) => {
      progress = p;
      for (const variant of variants) {
        for (const item of variant.edges) {
          const span = Math.max(0.0001, item.e.t1 - item.e.t0);
          const local = Math.min(1, Math.max(0, (p - item.e.t0) / span));
          if (item.lit && !item.e.dashed) item.lit.style.strokeDashoffset = `${item.route.length * (1 - local)}`;
          item.group?.setAttribute("data-lit", local >= 1 ? "1" : "0");
          if (variant.v === "h") {
            if (local >= 1) litEdges.add(item.e.key);
            else litEdges.delete(item.e.key);
          }
          if (item.head) {
            const moving = local > 0 && local < 1 && !item.e.dashed;
            item.head.setAttribute("opacity", moving ? "1" : "0");
            if (moving) {
              const pt = item.route.pointAt(item.route.length * local);
              item.head.setAttribute("cx", pt.x.toFixed(2));
              item.head.setAttribute("cy", pt.y.toFixed(2));
            }
          }
        }
        for (const item of variant.nodes) item.el?.setAttribute("data-lit", p >= item.n.t - 0.001 ? "1" : "0");
      }
    };

    let trigger: ScrollTrigger | null = null;
    if (scrub) {
      trigger = ScrollTrigger.create({
        trigger: root,
        start: "top 85%",
        end: "bottom 62%",
        onUpdate: (self) => applyTrace(self.progress),
        onRefresh: (self) => applyTrace(self.progress),
      });
      applyTrace(trigger.progress);
    } else {
      applyTrace(1);
    }

    // Packets: only on the visible layout, only while the figure is on screen.
    let visible = variants.find((v) => (v.svg?.getBoundingClientRect().width ?? 0) > 0) ?? null;
    const measure = () => {
      visible = variants.find((v) => (v.svg?.getBoundingClientRect().width ?? 0) > 0) ?? null;
    };
    const resize = new ResizeObserver(measure);
    resize.observe(root);

    let elapsed = 0;
    let running = false;
    const tick = (_time: number, deltaMs: number) => {
      elapsed += Math.min(deltaMs, 100) / 1000;
      if (!visible) return;
      const t = elapsed % schedule.period;
      for (const item of visible.edges) {
        if (!item.packet) continue;
        const lit = item.e.t1 <= progress + 1e-6;
        const local = (t - item.window.start) / item.window.duration;
        if (!lit || local < 0 || local > 1) {
          item.packet.setAttribute("opacity", "0");
          continue;
        }
        const pt = item.route.pointAt(item.route.length * local);
        const fade = Math.min(1, local / 0.1, (1 - local) / 0.1);
        item.packet.setAttribute("opacity", fade.toFixed(3));
        item.packet.setAttribute("transform", `translate(${pt.x.toFixed(2)} ${pt.y.toFixed(2)})`);
      }
    };
    const hideAll = () => {
      for (const variant of variants) for (const item of variant.edges) item.packet?.setAttribute("opacity", "0");
    };
    const start = () => {
      if (running || document.hidden) return;
      running = true;
      gsap.ticker.add(tick);
    };
    const stop = () => {
      if (!running) return;
      running = false;
      gsap.ticker.remove(tick);
      hideAll();
    };

    let onScreen = false;
    const io = new IntersectionObserver(
      ([entry]) => {
        onScreen = entry.isIntersecting;
        if (onScreen) {
          measure();
          start();
        } else stop();
      },
      { rootMargin: "80px 0px" },
    );
    io.observe(root);
    const onVisibility = () => (document.hidden ? stop() : onScreen && start());
    document.addEventListener("visibilitychange", onVisibility);
    const onMotionChange = () => {
      if (reduced.matches) {
        stop();
        trigger?.kill();
        trigger = null;
        applyTrace(1);
        for (const variant of variants) for (const item of variant.edges) item.head?.setAttribute("opacity", "0");
      }
    };
    reduced.addEventListener("change", onMotionChange);

    return () => {
      stop();
      io.disconnect();
      resize.disconnect();
      trigger?.kill();
      document.removeEventListener("visibilitychange", onVisibility);
      reduced.removeEventListener("change", onMotionChange);
      // Leave the figure fully drawn if it is shown again without effects (Activity).
      for (const variant of variants) {
        for (const item of variant.edges) {
          item.group?.setAttribute("data-lit", "1");
          if (item.lit) {
            item.lit.style.strokeDasharray = "";
            item.lit.style.strokeDashoffset = "";
          }
          item.head?.setAttribute("opacity", "0");
        }
        for (const item of variant.nodes) item.el?.setAttribute("data-lit", "1");
      }
    };
  }, [diagram, layouts, routes, scrub]);

  // Clear a transient hover when the figure is hidden by navigation.
  useEffect(() => () => setHover(null), []);

  const hopTarget = (key: string): Target => ({ edge: key });

  const svgProps = { routes: routes.h, focus, setHover, togglePin };
  const sides: ReactNode = (
    <div className="min-w-0">
      <p className="label text-ash">Data path</p>
      <ol className="mt-4 grid grid-cols-1 gap-x-8 border-t border-rule @min-[640px]:grid-cols-2 @min-[1180px]:grid-cols-3">
        {hops.map((edge, i) => {
          const key = edgeKey(edge);
          const isPinned = !!pinned && "edge" in pinned && pinned.edge === key;
          const isOn = focus?.edges.has(key) ?? false;
          return (
            <li key={key} className="border-b border-rule">
              <button
                type="button"
                aria-pressed={isPinned}
                className={cn(
                  "group flex w-full items-baseline gap-3 py-2.5 text-left font-mono text-[13px] leading-snug transition-colors",
                  focus && !isOn ? "text-ash" : "text-paper",
                )}
                onPointerEnter={() => setHover(hopTarget(key))}
                onPointerLeave={() => setHover(null)}
                onFocus={() => setHover(hopTarget(key))}
                onBlur={() => setHover(null)}
                onClick={() => togglePin(hopTarget(key))}
              >
                <span className="tabular w-6 shrink-0 text-ash">{String(i + 1).padStart(2, "0")}</span>
                <span className="min-w-0 flex-1">
                  {labels.get(edge.from)} <span aria-hidden="true">→</span>
                  <span className="visually-hidden"> to </span> {labels.get(edge.to)}
                  {edge.label ? <span className="block text-mist">{keepTogether(edge.label)}</span> : null}
                  {edge.dashed ? <span className="block text-ash">not on the live path</span> : null}
                </span>
                <span
                  aria-hidden="true"
                  className={cn(
                    "mt-1 h-1.5 w-1.5 shrink-0 rounded-full transition-colors",
                    isPinned ? "bg-signal" : "bg-transparent group-hover:bg-rule-strong",
                  )}
                />
              </button>
            </li>
          );
        })}
      </ol>
      <ul className="mt-5 flex flex-wrap gap-x-5 gap-y-2 font-mono text-[12px] text-mist" aria-label="Legend">
        {kinds.map((kind) => (
          <li key={kind} className="flex items-center gap-2">
            <LegendSwatch kind={kind} />
            {KIND_LABEL[kind]}
          </li>
        ))}
        {hasDashed ? (
          <li className="flex items-center gap-2">
            <svg viewBox="0 0 18 4" className="h-1 w-[18px]" aria-hidden="true">
              <path d="M0 2H18" stroke="var(--color-mist)" strokeWidth="1.25" strokeDasharray="4 4" />
            </svg>
            Not on the live path
          </li>
        ) : null}
        {hasPackets ? (
          <li className="flex items-center gap-2 motion-reduce:hidden">
            <span className="h-1.5 w-1.5 rounded-full bg-signal" aria-hidden="true" />
            Data in flight
          </li>
        ) : null}
      </ul>
    </div>
  );

  return (
    <figure ref={rootRef} className={cn("kv-flow @container", className)} aria-labelledby={titleId}>
      <p id={titleId} className="visually-hidden">
        {label}. {diagram.nodes.length} parts and {diagram.edges.length} links; the list after the diagram names
        each link.
      </p>
      <div className={cn("grid grid-cols-1 items-start gap-10", classes.body)}>
        <div className="min-w-0">
          <div className={classes.h}>
            <DiagramSvg layout={layouts.h} variant="h" {...svgProps} />
          </div>
          <div className={classes.vWide}>
            <DiagramSvg layout={layouts.vw} variant="vw" {...svgProps} routes={routes.vw} />
          </div>
          <div className={classes.vNarrow}>
            <DiagramSvg layout={layouts.vn} variant="vn" {...svgProps} routes={routes.vn} />
          </div>
        </div>
        {sides}
      </div>
    </figure>
  );
}

/** Width the horizontal layout needs before it scales, for page layout decisions. */
export function diagramDesignWidth(diagram: Diagram): number {
  return layoutHorizontal(diagram).width;
}

export const FLOW_MIN_SCALE = H.minScale;
