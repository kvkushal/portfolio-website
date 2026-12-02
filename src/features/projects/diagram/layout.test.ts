import { describe, expect, it } from "vitest";
import { projects } from "@/content/projects";
import { boxesOverlap, buildRoute, segmentHitsBox, type Box } from "./geometry";
import {
  columnCount,
  edgeKey,
  edgesInOrder,
  H,
  horizontalMinWidth,
  horizontalWidth,
  layoutHorizontal,
  layoutVertical,
  lineage,
  V_WIDTHS,
  type DiagramLayout,
} from "./layout";
import { MONO_ADVANCE, wrapText } from "./text";

const layoutsOf = (diagram: (typeof projects)[number]["diagram"]): DiagramLayout[] => [
  layoutHorizontal(diagram),
  layoutVertical(diagram, V_WIDTHS.wide),
  layoutVertical(diagram, V_WIDTHS.narrow),
];

const name = (l: DiagramLayout) => (l.orientation === "h" ? "horizontal" : `vertical ${l.width}`);

describe("wrapText", () => {
  it("breaks at spaces and keeps joiners with the word before", () => {
    expect(wrapText("pincode → district → state", 12)).toEqual(["pincode →", "district →", "state"]);
    expect(wrapText("19 rules · 57 → 39", 12)).toEqual(["19 rules", "57 → 39"]);
    expect(wrapText("score + reasons", 10)).toEqual(["score +", "reasons"]);
  });

  it("keeps a number with its unit or with what it counts", () => {
    expect(wrapText("LoRa 433 MHz · 62 B", 9)).toEqual(["LoRa", "433 MHz", "62 B"]);
    expect(wrapText("every 7 s", 7)).toEqual(["every", "7 s"]);
    expect(wrapText("DEI · 4 classes", 14)).toEqual(["DEI", "4 classes"]);
    expect(wrapText("54,753 words · 3 languages", 14)).toEqual(["54,753 words", "3 languages"]);
  });

  it("drops a middle-dot separator at a line break and keeps it inside a line", () => {
    expect(wrapText("ESP32 · pulse, motion", 30)).toEqual(["ESP32 · pulse, motion"]);
    expect(wrapText("LoRa 433 MHz · 62 B", 14)).toEqual(["LoRa 433 MHz", "62 B"]);
    expect(wrapText("SAFE · SUSPICIOUS · SCAM", 11)).toEqual(["SAFE", "SUSPICIOUS", "SCAM"]);
  });

  it("splits long words after a hyphen, slash or colon", () => {
    expect(wrapText("/analyze-image", 11)).toEqual(["/analyze-", "image"]);
    expect(wrapText("stream:update", 11)).toEqual(["stream:", "update"]);
    expect(wrapText("chatgpt-detector-roberta", 11)).toEqual(["chatgpt-", "detector-", "roberta"]);
  });
});

describe("buildRoute", () => {
  it("measures straight runs and rounded corners exactly", () => {
    const straight = buildRoute([
      { x: 0, y: 0 },
      { x: 100, y: 0 },
    ]);
    expect(straight.length).toBeCloseTo(100);
    expect(straight.pointAt(50)).toEqual({ x: 50, y: 0 });

    const bent = buildRoute(
      [
        { x: 0, y: 0 },
        { x: 50, y: 0 },
        { x: 50, y: 40 },
        { x: 100, y: 40 },
      ],
      8,
    );
    // Two quarter circles of radius 8 replace 4 × 8 units of straight line.
    expect(bent.length).toBeCloseTo(140 - 32 + Math.PI * 8);
    expect(bent.pointAt(0)).toEqual({ x: 0, y: 0 });
    const end = bent.pointAt(bent.length);
    expect(end.x).toBeCloseTo(100);
    expect(end.y).toBeCloseTo(40);
    expect(bent.d).toContain("A8 8 0 0 1");
    expect(bent.d).toContain("A8 8 0 0 0");
  });
});

describe("horizontal width thresholds", () => {
  it("keeps 13-unit text at 12 px or more at the switch width", () => {
    for (const columns of [3, 4, 5, 6, 7]) {
      const scale = horizontalMinWidth(columns) / horizontalWidth(columns);
      expect(13 * scale).toBeGreaterThanOrEqual(12);
      expect(scale).toBeGreaterThanOrEqual(H.minScale - 1e-9);
    }
  });
});

describe.each(projects.map((p) => [p.slug, p] as const))("%s diagram", (_slug, project) => {
  const { diagram } = project;

  it("uses the width the page reserves for it", () => {
    expect(layoutHorizontal(diagram).width).toBe(horizontalWidth(columnCount(diagram)));
  });

  it.each(layoutsOf(diagram).map((l) => [name(l), l] as const))("%s: boxes stay inside and apart", (_n, layout) => {
    for (const node of layout.nodes) {
      expect(node.x, node.id).toBeGreaterThanOrEqual(0);
      expect(node.y, node.id).toBeGreaterThanOrEqual(0);
      expect(node.x + node.w, node.id).toBeLessThanOrEqual(layout.width);
      expect(node.y + node.h, node.id).toBeLessThanOrEqual(layout.height);
    }
    for (let i = 0; i < layout.nodes.length; i++) {
      for (let j = i + 1; j < layout.nodes.length; j++) {
        const a = layout.nodes[i];
        const b = layout.nodes[j];
        expect(boxesOverlap(a, b, 4), `${a.id} overlaps ${b.id}`).toBe(false);
      }
    }
  });

  it.each(layoutsOf(diagram).map((l) => [name(l), l] as const))("%s: text fits its box", (_n, layout) => {
    for (const node of layout.nodes) {
      const inner = node.w - 2 * node.padX + 0.01;
      for (const line of node.titleLines) {
        expect([...line].length * MONO_ADVANCE * layout.type.title, `${node.id}: ${line}`).toBeLessThanOrEqual(inner);
      }
      for (const line of node.subLines) {
        expect([...line].length * MONO_ADVANCE * layout.type.sub, `${node.id}: ${line}`).toBeLessThanOrEqual(inner);
      }
      // No word is cut in two in a title.
      expect(node.titleLines.join(" ").replace(/\s+/g, " ")).toBe(node.label.replace(/\s+/g, " "));
    }
  });

  it.each(layoutsOf(diagram).map((l) => [name(l), l] as const))("%s: edges avoid other boxes", (_n, layout) => {
    const byId = new Map(layout.nodes.map((n) => [n.id, n]));
    for (const edge of layout.edges) {
      for (let i = 1; i < edge.points.length; i++) {
        for (const node of layout.nodes) {
          if (node.id === edge.from || node.id === edge.to) continue;
          expect(
            segmentHitsBox(edge.points[i - 1], edge.points[i], node),
            `${edge.key} crosses ${node.id}`,
          ).toBe(false);
        }
      }
      // Edges leave and enter at the box faces.
      const from = byId.get(edge.from)!;
      const to = byId.get(edge.to)!;
      const first = edge.points[0];
      const last = edge.points[edge.points.length - 1];
      const onFace = (p: { x: number; y: number }, b: Box) =>
        Math.abs(p.x - b.x) < 0.5 ||
        Math.abs(p.x - (b.x + b.w)) < 0.5 ||
        Math.abs(p.y - b.y) < 0.5 ||
        Math.abs(p.y - (b.y + b.h)) < 0.5;
      expect(onFace(first, from), `${edge.key} start`).toBe(true);
      expect(onFace(last, to), `${edge.key} end`).toBe(true);
      expect(edge.t1).toBeGreaterThanOrEqual(edge.t0);
    }
  });

  it.each(layoutsOf(diagram).map((l) => [name(l), l] as const))("%s: labels clear boxes and each other", (_n, layout) => {
    const labelled = layout.edges.filter((e) => e.label);
    for (const edge of labelled) {
      const box = edge.label!.box;
      expect(box.x, edge.key).toBeGreaterThanOrEqual(-0.5);
      expect(box.x + box.w, edge.key).toBeLessThanOrEqual(layout.width + 0.5);
      for (const node of layout.nodes) {
        expect(boxesOverlap(box, node, -1), `${edge.key} label over ${node.id}`).toBe(false);
      }
    }
    for (let i = 0; i < labelled.length; i++) {
      for (let j = i + 1; j < labelled.length; j++) {
        expect(
          boxesOverlap(labelled[i].label!.box, labelled[j].label!.box, -1),
          `${labelled[i].key} label over ${labelled[j].key}`,
        ).toBe(false);
      }
    }
  });

  it("flows downward in the vertical layouts", () => {
    for (const width of [V_WIDTHS.narrow, V_WIDTHS.wide]) {
      const layout = layoutVertical(diagram, width);
      for (const edge of layout.edges) {
        const first = edge.points[0];
        const last = edge.points[edge.points.length - 1];
        expect(last.y, edge.key).toBeGreaterThan(first.y);
      }
    }
  });

  it("orders the hop list and finds lineages", () => {
    const ordered = edgesInOrder(diagram);
    expect(ordered).toHaveLength(diagram.edges.length);
    const first = ordered[0];
    const line = lineage(diagram, { edge: edgeKey(first) });
    expect(line.nodes.has(first.from)).toBe(true);
    expect(line.nodes.has(first.to)).toBe(true);
    for (const node of diagram.nodes) {
      const own = lineage(diagram, { node: node.id });
      expect(own.nodes.has(node.id)).toBe(true);
    }
  });
});

describe("variant classes", () => {
  it("switch to the horizontal layout exactly where its text reaches 12 px", async () => {
    const { expectedThreshold, writtenThreshold } = await import("./variants");
    for (const columns of [2, 3, 4, 5, 6, 7]) {
      expect(writtenThreshold(columns), `${columns} columns`).toBe(expectedThreshold(columns));
    }
  });
});
