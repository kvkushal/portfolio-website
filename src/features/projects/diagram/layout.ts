import { DIAGRAM_GRID } from "@/content/projects";
import type { Diagram, DiagramEdge, DiagramNode, DiagramNodeKind } from "@/content/types";
import { boxesOverlap, segmentHitsBox, type Box, type Pt } from "./geometry";
import { charsThatFit, longestWord, MONO_ADVANCE, wrapText } from "./text";

/**
 * Lays out a project diagram two ways from the same content.
 *
 * Horizontal ("h"): the content's own grid, columns left to right. Text is set
 * at 15 and 13 units and the SVG may scale down to 12/13 of its size, so text
 * never renders below 12 px. Below that width the page shows the vertical
 * layout instead.
 *
 * Vertical ("v"): columns become levels from top to bottom and rows become
 * lanes side by side. Nodes in one column joined by an edge get levels of
 * their own, so every edge still points down. Built at a fixed width (320 or
 * 560 units) and shown at about 1:1.
 *
 * Edges are orthogonal. Where a node has several inputs, the bend sits next to
 * it and the label rides on the source's run; otherwise the bend sits next to
 * the source and the label rides on the run into the target.
 */

export type Orientation = "h" | "v";
export type Direction = "right" | "down" | "up" | "left";

export interface TypeScale {
  title: number;
  sub: number;
  edge: number;
  titleLine: number;
  subLine: number;
  edgeLine: number;
}

export interface LaidOutNode extends Box {
  id: string;
  kind: DiagramNodeKind;
  label: string;
  sublabel?: string;
  titleLines: string[];
  subLines: string[];
  col: number;
  row: number;
  /** Inner padding used for the text. */
  padX: number;
  padY: number;
  /** Trace time (0..1) at which the scroll trace reaches this node. */
  t: number;
}

export interface EdgeLabel {
  lines: string[];
  /** x of the anchor and y of the first baseline. */
  x: number;
  y: number;
  align: "middle" | "start";
  /** Area the text covers, used for the background chip and collision tests. */
  box: Box;
  /** Draw a background chip so lines passing under stay readable. */
  chip: boolean;
}

export interface LaidOutEdge {
  key: string;
  from: string;
  to: string;
  points: Pt[];
  label?: EdgeLabel;
  animated: boolean;
  dashed: boolean;
  dir: Direction;
  /** Trace window on 0..1. */
  t0: number;
  t1: number;
}

export interface DiagramLayout {
  orientation: Orientation;
  width: number;
  height: number;
  type: TypeScale;
  nodes: LaidOutNode[];
  edges: LaidOutEdge[];
}

export const edgeKey = (edge: Pick<DiagramEdge, "from" | "to">) => `${edge.from}->${edge.to}`;

/** Grid cell of a content node (columns and rows may be halves). */
export function gridOf(node: Pick<DiagramNode, "x" | "y">): { col: number; row: number } {
  const col = Math.round(((node.x - DIAGRAM_GRID.marginX) / DIAGRAM_GRID.column) * 2) / 2;
  const row = Math.round(((node.y - DIAGRAM_GRID.marginY) / DIAGRAM_GRID.row) * 2) / 2;
  return { col, row };
}

// Horizontal metrics, in SVG units. Node width and column gap shrink a little
// for wider diagrams so they fit common laptop widths at 12 px text or more.
export const H = {
  rowGap: 46,
  outer: 8,
  top: 24,
  padX: 12,
  padY: 11,
  subGap: 3,
  inset: 10,
  /** Smallest size the SVG may render at: 12 px for 13-unit text. */
  minScale: 12 / 13,
  type: { title: 15, sub: 13, edge: 13, titleLine: 19, subLine: 17, edgeLine: 16 } satisfies TypeScale,
} as const;

/** Node width and gap between columns for a horizontal layout with this many columns. */
export function horizontalMetrics(columns: number): { nodeW: number; gapX: number } {
  if (columns <= 4) return { nodeW: 160, gapX: 96 };
  if (columns === 5) return { nodeW: 152, gapX: 86 };
  if (columns === 6) return { nodeW: 136, gapX: 80 };
  return { nodeW: 128, gapX: 76 };
}

// Vertical metrics.
export const V = {
  laneGap: 8,
  levelGap: 62,
  outer: 4,
  padX: 6,
  padY: 10,
  subGap: 3,
  inset: 16,
  maxNodeW: 248,
} as const;

/** Widths the vertical layout is built at; the page picks one by container width. */
export const V_WIDTHS = { narrow: 320, wide: 560 } as const;

export function columnCount(diagram: Diagram): number {
  return Math.max(...diagram.nodes.map((n) => gridOf(n).col)) + 1;
}

/** Width of the horizontal layout for a diagram with this many columns. */
export function horizontalWidth(columns: number): number {
  const { nodeW, gapX } = horizontalMetrics(columns);
  return 2 * H.outer + columns * nodeW + (columns - 1) * gapX;
}

/** Container width (px) from which the horizontal layout keeps text at 12 px or more. */
export function horizontalMinWidth(columns: number): number {
  return Math.ceil(horizontalWidth(columns) * H.minScale - 1e-9);
}

function nodeHeight(titleLines: number, subLines: number, type: TypeScale, padY: number, subGap: number): number {
  return padY * 2 + titleLines * type.titleLine + (subLines > 0 ? subGap + subLines * type.subLine : 0);
}

/** Map a position along the flow to trace time: upstream first. */
function traceTime(main: number, maxMain: number): number {
  if (maxMain <= 0) return 0;
  return 0.04 + 0.86 * (main / maxMain);
}

function incomingAcross(diagram: Diagram, id: string, main: Map<string, number>): number {
  return diagram.edges.filter((e) => e.to === id && main.get(e.from) !== main.get(e.to)).length;
}

function labelBlock(
  lines: string[],
  type: TypeScale,
  anchor: Pt,
  align: "middle" | "start",
  verticalCenter: boolean,
  chip: boolean,
): EdgeLabel {
  const width = Math.max(...lines.map((l) => [...l].length)) * MONO_ADVANCE * type.edge;
  const height = lines.length * type.edgeLine;
  const top = verticalCenter ? anchor.y - height / 2 : anchor.y - height;
  const firstBaseline = top + type.edgeLine * 0.75;
  const left = align === "middle" ? anchor.x - width / 2 : anchor.x;
  return {
    lines,
    x: anchor.x,
    y: firstBaseline,
    align,
    chip,
    box: { x: left - 4, y: top - 2, w: width + 8, h: height + 4 },
  };
}

/** True when a route keeps clear of every box but its own ends, and its label covers no box. */
function routeIsClear(points: Pt[], label: EdgeLabel | undefined, boxes: LaidOutNode[], from: string, to: string): boolean {
  const pad = 6;
  for (let i = 1; i < points.length; i++) {
    for (const b of boxes) {
      if (b.id === from || b.id === to) continue;
      if (segmentHitsBox(points[i - 1], points[i], { x: b.x - pad, y: b.y - pad, w: b.w + 2 * pad, h: b.h + 2 * pad }, 0)) {
        return false;
      }
    }
  }
  return !label || boxes.every((b) => !boxesOverlap(label.box, b, 2));
}

interface Placed {
  node: LaidOutNode;
  cx: number;
  cy: number;
}

export function layoutHorizontal(diagram: Diagram): DiagramLayout {
  const type = H.type;
  const maxCol = columnCount(diagram) - 1;
  const { nodeW, gapX } = horizontalMetrics(maxCol + 1);
  const innerW = nodeW - 2 * H.padX;
  const grids = new Map(diagram.nodes.map((n) => [n.id, gridOf(n)]));
  const maxRow = Math.max(...[...grids.values()].map((g) => g.row));
  const occupied = (col: number, row: number) => [...grids.values()].some((g) => g.col === col && g.row === row);

  const wrapped = diagram.nodes.map((n) => ({
    n,
    titleLines: wrapText(n.label, charsThatFit(innerW, type.title)),
    subLines: n.sublabel ? wrapText(n.sublabel, charsThatFit(innerW, type.sub)) : [],
  }));
  const heights = wrapped.map((w) => nodeHeight(w.titleLines.length, w.subLines.length, type, H.padY, H.subGap));
  const maxH = Math.max(...heights);
  const pitchX = nodeW + gapX;
  const pitchY = maxH + H.rowGap;

  const placed = new Map<string, Placed>();
  wrapped.forEach((w, i) => {
    const g = grids.get(w.n.id)!;
    const cx = H.outer + nodeW / 2 + g.col * pitchX;
    const cy = H.top + maxH / 2 + g.row * pitchY;
    const h = heights[i];
    placed.set(w.n.id, {
      cx,
      cy,
      node: {
        id: w.n.id,
        kind: w.n.kind,
        label: w.n.label,
        sublabel: w.n.sublabel,
        titleLines: w.titleLines,
        subLines: w.subLines,
        col: g.col,
        row: g.row,
        padX: H.padX,
        padY: H.padY,
        x: cx - nodeW / 2,
        y: cy - h / 2,
        w: nodeW,
        h,
        t: traceTime(g.col, maxCol),
      },
    });
  });

  const nodes = [...placed.values()].map((p) => p.node);
  const main = new Map([...grids].map(([id, g]) => [id, g.col]));
  const edges: LaidOutEdge[] = diagram.edges.map((e) => {
    const a = placed.get(e.from)!;
    const b = placed.get(e.to)!;
    const ga = grids.get(e.from)!;
    const gb = grids.get(e.to)!;
    const base = {
      key: edgeKey(e),
      from: e.from,
      to: e.to,
      animated: e.animated !== false,
      dashed: e.dashed === true,
    };

    if (ga.col === gb.col) {
      // Same column: a vertical edge, label to its right.
      const down = gb.row > ga.row;
      const start = { x: a.cx, y: down ? a.node.y + a.node.h : a.node.y };
      const end = { x: b.cx, y: down ? b.node.y : b.node.y + b.node.h };
      const label = e.label
        ? labelBlock(
            wrapText(e.label, charsThatFit(nodeW / 2 + gapX - 24, type.edge)),
            type,
            { x: a.cx + 9, y: (start.y + end.y) / 2 },
            "start",
            true,
            false,
          )
        : undefined;
      return {
        ...base,
        points: [start, end],
        label,
        dir: down ? "down" : "up",
        t0: traceTime(ga.col + 0.15, maxCol),
        t1: traceTime(ga.col + 0.5, maxCol),
      };
    }

    const start = { x: a.node.x + a.node.w, y: a.cy };
    const end = { x: b.node.x, y: b.cy };
    // Labels sit above their run, or below it when the bend's vertical segment
    // meets the run from above, so they can use the whole gap either way.
    const labelOn = (run: { x0: number; x1: number; y: number; below?: boolean }) => {
      if (!e.label) return undefined;
      const lines = wrapText(e.label, charsThatFit(run.x1 - run.x0, type.edge));
      const anchor = { x: (run.x0 + run.x1) / 2, y: run.below ? run.y + 6 + lines.length * type.edgeLine : run.y - 6 };
      return labelBlock(lines, type, anchor, "middle", false, false);
    };

    const late = () => {
      // Bend next to the target; the label rides on the source's row.
      const bendX = end.x - H.inset;
      const blocked = occupied(gb.col, ga.row);
      return {
        points: [start, { x: bendX, y: a.cy }, { x: bendX, y: b.cy }, end],
        label: labelOn({ x0: start.x + 4, x1: blocked ? bendX - 6 : end.x - 4, y: a.cy, below: b.cy < a.cy }),
      };
    };
    const early = () => {
      // Bend next to the source; the label rides on the target's row.
      const bendX = start.x + H.inset;
      const blocked = occupied(ga.col, gb.row);
      return {
        points: [start, { x: bendX, y: a.cy }, { x: bendX, y: b.cy }, end],
        label: labelOn({ x0: blocked ? bendX + 6 : start.x + 4, x1: end.x - 4, y: b.cy, below: a.cy < b.cy }),
      };
    };

    let route: { points: Pt[]; label: EdgeLabel | undefined };
    if (Math.abs(a.cy - b.cy) < 0.5) {
      route = { points: [start, end], label: labelOn({ x0: start.x + 4, x1: end.x - 4, y: start.y }) };
    } else {
      const candidates = incomingAcross(diagram, e.to, main) > 1 ? [late(), early()] : [early(), late()];
      route = candidates.find((c) => routeIsClear(c.points, c.label, nodes, e.from, e.to)) ?? candidates[0];
    }

    return {
      ...base,
      ...route,
      dir: "right",
      t0: traceTime(ga.col + 0.12, maxCol),
      t1: traceTime(gb.col, maxCol),
    };
  });

  const width = horizontalWidth(maxCol + 1);
  const bottom = Math.max(...nodes.map((n) => n.y + n.h), ...edges.map((e) => (e.label ? e.label.box.y + e.label.box.h : 0)));
  const height = Math.ceil(Math.max(bottom, H.top + maxH + maxRow * pitchY) + H.outer + 4);
  return { orientation: "h", width, height, type, nodes, edges };
}

/** Sub-levels inside each column so edges within a column point down. */
function subLevels(diagram: Diagram, grids: Map<string, { col: number; row: number }>): Map<string, number> {
  const sub = new Map(diagram.nodes.map((n) => [n.id, 0]));
  const inColumn = diagram.edges.filter((e) => grids.get(e.from)!.col === grids.get(e.to)!.col);
  // Longest path inside the column; content diagrams are acyclic.
  for (let pass = 0; pass < diagram.nodes.length; pass++) {
    let changed = false;
    for (const e of inColumn) {
      const want = sub.get(e.from)! + 1;
      if (sub.get(e.to)! < want) {
        sub.set(e.to, want);
        changed = true;
      }
    }
    if (!changed) break;
  }
  return sub;
}

export function layoutVertical(diagram: Diagram, width: number = V_WIDTHS.narrow): DiagramLayout {
  const grids = new Map(diagram.nodes.map((n) => [n.id, gridOf(n)]));
  const sub = subLevels(diagram, grids);
  const maxRow = Math.max(...[...grids.values()].map((g) => g.row));
  const maxCol = Math.max(...[...grids.values()].map((g) => g.col));

  // Levels in order of (column, sub-level).
  const levelKeys = [...new Set(diagram.nodes.map((n) => `${grids.get(n.id)!.col}:${sub.get(n.id)}`))]
    .map((k) => k.split(":").map(Number) as [number, number])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const level = new Map(
    diagram.nodes.map((n) => {
      const g = grids.get(n.id)!;
      return [n.id, levelKeys.findIndex(([c, s]) => c === g.col && s === sub.get(n.id))] as const;
    }),
  );
  const maxSubIn = (col: number) =>
    Math.max(...diagram.nodes.filter((n) => grids.get(n.id)!.col === col).map((n) => sub.get(n.id)!));
  const flowPosition = (id: string) => {
    const g = grids.get(id)!;
    const m = maxSubIn(g.col);
    return g.col + (m > 0 ? (0.6 * sub.get(id)!) / m : 0);
  };

  // Lanes are the content rows. Busier lanes get more width: the main chain
  // reads on fewer lines and a lane with one side node does not take half.
  const slots = Math.floor(maxRow) + 1;
  const usable = width - 2 * V.outer;
  const counts = Array.from({ length: slots }, (_, r) => diagram.nodes.filter((n) => grids.get(n.id)!.row === r).length);
  const maxCount = Math.max(1, ...counts);
  const weights = counts.map((c) => 1 + 0.6 * (c / maxCount));
  const weightSum = weights.reduce((a, b) => a + b, 0);
  const free = usable - (slots - 1) * V.laneGap;
  const laneWidths = weights.map((w) => Math.min(V.maxNodeW, (free * w) / weightSum));
  const spread = laneWidths.reduce((a, b) => a + b, 0) + (slots - 1) * V.laneGap;
  const laneCenters: number[] = [];
  {
    let x = V.outer + (usable - spread) / 2;
    for (const w of laneWidths) {
      laneCenters.push(x + w / 2);
      x += w + V.laneGap;
    }
  }
  const laneX = (row: number) => {
    if (slots === 1) return width / 2;
    const lo = Math.floor(row);
    const hi = Math.min(slots - 1, Math.ceil(row));
    return lo === hi ? laneCenters[lo] : (laneCenters[lo] + laneCenters[hi]) / 2;
  };
  const laneWidth = (row: number) => {
    const lo = Math.floor(row);
    const hi = Math.min(slots - 1, Math.ceil(row));
    return lo === hi ? laneWidths[lo] : Math.min(laneWidths[lo], laneWidths[hi]);
  };
  const laneW = Math.min(...laneWidths);

  const wide = width >= V_WIDTHS.wide;
  const titleSize = wide ? 15 : slots >= 3 ? 13 : 14;
  const subSize = wide ? 13 : 12.5;
  const type: TypeScale = {
    title: titleSize,
    sub: subSize,
    edge: subSize,
    titleLine: Math.round(titleSize * 1.3),
    subLine: Math.round(subSize * 1.3),
    edgeLine: Math.round(subSize * 1.3),
  };

  // Box per node: its lane, widened into empty neighbouring lanes when a word would not fit.
  const boxes = new Map<string, { x: number; w: number; cx: number }>();
  for (const n of diagram.nodes) {
    const g = grids.get(n.id)!;
    const cx = laneX(g.row);
    const own = laneWidth(g.row);
    const needed = longestWord(n.label) * MONO_ADVANCE * type.title + 2 * V.padX + 2;
    let x = cx - own / 2;
    let w = own;
    if (needed > own) {
      const neighbours = diagram.nodes.filter((m) => m.id !== n.id && level.get(m.id) === level.get(n.id));
      const leftLimit = Math.max(
        V.outer,
        ...neighbours
          .filter((m) => grids.get(m.id)!.row < g.row)
          .map((m) => laneX(grids.get(m.id)!.row) + laneWidth(grids.get(m.id)!.row) / 2 + V.laneGap),
      );
      const rightLimit = Math.min(
        width - V.outer,
        ...neighbours
          .filter((m) => grids.get(m.id)!.row > g.row)
          .map((m) => laneX(grids.get(m.id)!.row) - laneWidth(grids.get(m.id)!.row) / 2 - V.laneGap),
      );
      w = Math.min(needed, rightLimit - leftLimit);
      x = Math.min(Math.max(cx - w / 2, leftLimit), rightLimit - w);
    }
    boxes.set(n.id, { x, w, cx });
  }

  const wrapped = diagram.nodes.map((n) => {
    const inner = boxes.get(n.id)!.w - 2 * V.padX;
    return {
      n,
      titleLines: wrapText(n.label, charsThatFit(inner, type.title)),
      subLines: n.sublabel ? wrapText(n.sublabel, charsThatFit(inner, type.sub)) : [],
    };
  });
  const heightOf = new Map(
    wrapped.map((w) => [w.n.id, nodeHeight(w.titleLines.length, w.subLines.length, type, V.padY, V.subGap)]),
  );
  const levelHeights = levelKeys.map((_, li) =>
    Math.max(...diagram.nodes.filter((n) => level.get(n.id) === li).map((n) => heightOf.get(n.id)!)),
  );
  const levelTop: number[] = [];
  let y = V.outer + 2;
  for (const h of levelHeights) {
    levelTop.push(y);
    y += h + V.levelGap;
  }

  const maxFlow = maxCol + 0.6;
  const placed = new Map<string, Placed>();
  for (const w of wrapped) {
    const g = grids.get(w.n.id)!;
    const li = level.get(w.n.id)!;
    const h = heightOf.get(w.n.id)!;
    const box = boxes.get(w.n.id)!;
    const cy = levelTop[li] + levelHeights[li] / 2;
    placed.set(w.n.id, {
      cx: box.cx,
      cy,
      node: {
        id: w.n.id,
        kind: w.n.kind,
        label: w.n.label,
        sublabel: w.n.sublabel,
        titleLines: w.titleLines,
        subLines: w.subLines,
        col: g.col,
        row: g.row,
        padX: V.padX,
        padY: V.padY,
        x: box.x,
        y: cy - h / 2,
        w: box.w,
        h,
        t: traceTime(flowPosition(w.n.id), maxFlow),
      },
    });
  }

  const nodes = [...placed.values()].map((p) => p.node);
  const edges: LaidOutEdge[] = diagram.edges.map((e) => {
    const a = placed.get(e.from)!;
    const b = placed.get(e.to)!;
    const base = {
      key: edgeKey(e),
      from: e.from,
      to: e.to,
      animated: e.animated !== false,
      dashed: e.dashed === true,
    };
    const start = { x: a.cx, y: a.node.y + a.node.h };
    const end = { x: b.cx, y: b.node.y };
    const labelOn = (run: { y0: number; y1: number; x: number }) =>
      e.label
        ? labelBlock(
            wrapText(e.label, charsThatFit(laneW + V.laneGap - 12, type.edge)),
            type,
            { x: run.x, y: (run.y0 + run.y1) / 2 },
            "middle",
            true,
            true,
          )
        : undefined;

    const late = () => {
      const bendY = end.y - V.inset;
      return {
        points: [start, { x: a.cx, y: bendY }, { x: b.cx, y: bendY }, end],
        label: labelOn({ y0: start.y, y1: bendY - 6, x: a.cx }),
      };
    };
    const early = () => {
      const bendY = start.y + V.inset;
      return {
        points: [start, { x: a.cx, y: bendY }, { x: b.cx, y: bendY }, end],
        label: labelOn({ y0: bendY + 6, y1: end.y - 4, x: b.cx }),
      };
    };

    let route: { points: Pt[]; label: EdgeLabel | undefined };
    if (Math.abs(a.cx - b.cx) < 0.5) {
      route = { points: [start, end], label: labelOn({ y0: start.y, y1: end.y, x: a.cx }) };
    } else {
      const candidates = incomingAcross(diagram, e.to, level) > 1 ? [late(), early()] : [early(), late()];
      route = candidates.find((c) => routeIsClear(c.points, c.label, nodes, e.from, e.to)) ?? candidates[0];
    }

    return {
      ...base,
      ...route,
      dir: "down",
      t0: Math.min(a.node.t + 0.03, b.node.t),
      t1: b.node.t,
    };
  });

  const height = Math.ceil(Math.max(...nodes.map((n) => n.y + n.h)) + V.outer + 2);
  return { orientation: "v", width, height, type, nodes, edges };
}

export interface Lineage {
  nodes: Set<string>;
  edges: Set<string>;
}

/** Everything upstream and downstream of a node, or of an edge's two ends. */
export function lineage(diagram: Diagram, target: { node: string } | { edge: string }): Lineage {
  const nodes = new Set<string>();
  const edges = new Set<string>();
  const walk = (start: string, forward: boolean) => {
    const stack = [start];
    while (stack.length) {
      const id = stack.pop()!;
      for (const e of diagram.edges) {
        const from = forward ? e.from : e.to;
        const to = forward ? e.to : e.from;
        if (from !== id) continue;
        edges.add(edgeKey(e));
        if (!nodes.has(to)) {
          nodes.add(to);
          stack.push(to);
        }
      }
    }
  };

  if ("node" in target) {
    nodes.add(target.node);
    walk(target.node, true);
    walk(target.node, false);
  } else {
    const edge = diagram.edges.find((e) => edgeKey(e) === target.edge);
    if (!edge) return { nodes, edges };
    edges.add(target.edge);
    nodes.add(edge.from);
    nodes.add(edge.to);
    walk(edge.to, true);
    walk(edge.from, false);
  }
  return { nodes, edges };
}

/** Edges in reading order: by the column they leave, then top to bottom. */
export function edgesInOrder(diagram: Diagram): DiagramEdge[] {
  const grid = new Map(diagram.nodes.map((n) => [n.id, gridOf(n)]));
  return [...diagram.edges].sort((a, b) => {
    const ga = grid.get(a.from)!;
    const gb = grid.get(b.from)!;
    const ta = grid.get(a.to)!;
    const tb = grid.get(b.to)!;
    return ga.col - gb.col || ga.row - gb.row || ta.col - tb.col || ta.row - tb.row;
  });
}
