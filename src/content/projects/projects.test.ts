import path from "node:path";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { chapterById } from "../chapters";
import { PROJECT_SLUGS, type Project, type ProjectSlug } from "../types";
import { DIAGRAM_NODE, getProject, nextProject, projectBySlug, projects } from "./index";

const PUBLIC_DIR = fileURLToPath(new URL("../../../public", import.meta.url));

function publicFile(src: string): string {
  return path.join(PUBLIC_DIR, src);
}

/** Every human-readable string in a project, for the copy checks. */
function prose(project: Project): string[] {
  const optional = (value: string | undefined): string[] => (value ? [value] : []);
  return [
    project.title,
    project.kicker,
    project.oneLiner,
    project.context,
    ...optional(project.team?.note),
    ...optional(project.award),
    ...project.stack,
    ...project.problem,
    ...project.built.flatMap((section) => [section.heading, ...section.points]),
    ...project.metrics.flatMap((metric) => [metric.label, ...optional(metric.context)]),
    ...project.decisions,
    ...project.images.flatMap((image) => [image.alt, ...optional(image.caption)]),
    ...optional(project.video?.caption),
    ...project.links.map((link) => link.label),
    ...project.chipNotes,
    ...project.diagram.nodes.flatMap((node) => [node.label, ...optional(node.sublabel)]),
    ...project.diagram.edges.flatMap((edge) => optional(edge.label)),
  ];
}

const cases = projects.map((project) => [project.slug, project] as const);

describe("project list", () => {
  it("has the 8 projects in the decided order, P1 HALO to P8 F1", () => {
    expect(projects).toHaveLength(8);
    expect(projects.map((project) => project.p)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(projects.map((project) => project.slug)).toEqual([...PROJECT_SLUGS]);
    expect(projects[0].title).toBe("HALO");
    expect(projects[7].title).toBe("F1 Race Predictor");
  });

  it("has unique slugs, each indexed under itself", () => {
    expect(new Set(projects.map((project) => project.slug)).size).toBe(projects.length);
    for (const slug of PROJECT_SLUGS) expect(projectBySlug[slug].slug).toBe(slug);
  });

  it("looks projects up safely and wraps the next-project link", () => {
    expect(getProject("halo")).toBe(projectBySlug.halo);
    expect(getProject("streamprobex")).toBeUndefined();
    expect(nextProject("halo").slug).toBe("g2p");
    expect(nextProject("f1-race-predictor").slug).toBe("halo");
  });

  it("matches the P-numbers and kickers in the chapter list", () => {
    for (const project of projects) {
      expect(chapterById[project.slug].p).toBe(project.p);
      expect(chapterById[project.slug].kicker).toBe(project.kicker);
    }
  });
});

describe.each(cases)("%s", (slug, project) => {
  it("has the required shape", () => {
    expect(project.title.length).toBeGreaterThan(0);
    expect(project.oneLiner).toMatch(/[.]$/);
    expect(project.oneLiner.split(/(?<=[.!?])\s+/)).toHaveLength(1);
    expect(project.context.length).toBeGreaterThan(0);
    expect(project.stack.length).toBeGreaterThan(0);
    expect(project.problem.length).toBeGreaterThanOrEqual(2);
    expect(project.problem.length).toBeLessThanOrEqual(4);
    expect(project.built.length).toBeGreaterThanOrEqual(2);
    expect(project.built.length).toBeLessThanOrEqual(4);
    for (const section of project.built) expect(section.points.length).toBeGreaterThan(0);
    expect(project.decisions.length).toBeGreaterThan(0);
    expect(project.chipNotes.length).toBeGreaterThanOrEqual(6);
    expect(project.chipNotes.length).toBeLessThanOrEqual(12);
    expect(project.links.length).toBeGreaterThan(0);
  });

  it("gives every metric a value, a label and a non-empty source", () => {
    expect(project.metrics.length).toBeGreaterThanOrEqual(3);
    expect(project.metrics.length).toBeLessThanOrEqual(6);
    for (const metric of project.metrics) {
      expect(metric.value.trim()).not.toBe("");
      expect(metric.label.trim()).not.toBe("");
      expect(metric.source.trim()).not.toBe("");
    }
  });

  it("has a diagram whose edges reference existing nodes", () => {
    const { nodes, edges } = project.diagram;
    const ids = nodes.map((node) => node.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(edges.length).toBeGreaterThan(0);

    const pairs = new Set<string>();
    for (const edge of edges) {
      expect(ids).toContain(edge.from);
      expect(ids).toContain(edge.to);
      expect(edge.from).not.toBe(edge.to);
      const pair = `${edge.from}->${edge.to}`;
      expect(pairs.has(pair)).toBe(false);
      pairs.add(pair);
    }

    const connected = new Set(edges.flatMap((edge) => [edge.from, edge.to]));
    for (const id of ids) expect(connected.has(id)).toBe(true);
  });

  it("lays the diagram out left to right, inside its box, without overlaps", () => {
    const { width, height, nodes, edges } = project.diagram;
    const halfW = DIAGRAM_NODE.width / 2;
    const halfH = DIAGRAM_NODE.height / 2;

    for (const node of nodes) {
      expect(node.x - halfW).toBeGreaterThanOrEqual(0);
      expect(node.x + halfW).toBeLessThanOrEqual(width);
      expect(node.y - halfH).toBeGreaterThanOrEqual(0);
      expect(node.y + halfH).toBeLessThanOrEqual(height);
    }

    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const apart =
          Math.abs(nodes[i].x - nodes[j].x) >= DIAGRAM_NODE.width ||
          Math.abs(nodes[i].y - nodes[j].y) >= DIAGRAM_NODE.height;
        expect(apart, `${nodes[i].id} overlaps ${nodes[j].id}`).toBe(true);
      }
    }

    const byId = new Map(nodes.map((node) => [node.id, node]));
    for (const edge of edges) {
      const from = byId.get(edge.from);
      const to = byId.get(edge.to);
      expect(from && to && to.x >= from.x, `${edge.from}->${edge.to} points left`).toBe(true);
    }
  });

  it("points every image at a real file under public/ with the stated size", async () => {
    for (const image of project.images) {
      expect(image.src.startsWith(`/images/projects/${slug}/`)).toBe(true);
      const file = publicFile(image.src);
      expect(existsSync(file), `${image.src} is missing`).toBe(true);

      const meta = await sharp(file).metadata();
      expect(meta.format).toBe("webp");
      expect(meta.width).toBe(image.width);
      expect(meta.height).toBe(image.height);
      // Photos must not carry EXIF (camera, GPS) or other metadata.
      expect(meta.exif).toBeUndefined();
      expect(meta.icc).toBeUndefined();

      expect(image.alt.length).toBeGreaterThan(30);
    }
  });

  it("uses a Cloudinary video with a local poster, if it has a video", () => {
    if (!project.video) return;
    expect(project.video.src).toMatch(/^https:\/\/res\.cloudinary\.com\/dywnxdmgf\/video\/upload\/.+\.mp4$/);
    expect(project.video.caption.length).toBeGreaterThan(20);
    if (project.video.poster) {
      expect(project.video.poster.startsWith(`/images/projects/${slug}/`)).toBe(true);
      expect(existsSync(publicFile(project.video.poster)), `${project.video.poster} is missing`).toBe(true);
    }
  });

  it("links only to https pages, never to a PDF", () => {
    for (const link of project.links) {
      expect(link.href).toMatch(/^https:\/\//);
      expect(link.href).not.toMatch(/\.pdf($|[?#])/i);
    }
  });

  it("keeps the copy plain", () => {
    for (const text of prose(project)) {
      expect(text, text).toBe(text.trim());
      expect(text, text).not.toMatch(/ {2}/);
      // No em or en dashes in prose (metric values may hold numeric ranges).
      expect(text, text).not.toMatch(/[—–]/);
      expect(text, text).not.toMatch(/[“”‘’]/);
      expect(text, text).not.toMatch(
        /\b(seamless(ly)?|cutting-edge|leverag(e|es|ed|ing)|utili[sz](e|es|ed|ing)|robust|groundbreaking|state-of-the-art|delve|showcas(e|es|ed|ing)|pivotal|crucial|vibrant|testament|tapestry|game-chang(er|ing)|world-class|empower(s|ed|ing)?|additionally|moreover|furthermore)\b/i,
      );
    }
  });

  it("never says who built which part", () => {
    for (const text of prose(project)) {
      expect(text, text).not.toMatch(
        /\b(Kushal|Hemanth Raj|Rohan R|he|she)( KV| MV)?( also)? (built|wrote|owned|led|designed|developed|trained|scored|chose|used|handled)\b/i,
      );
      expect(text, text).not.toMatch(/\b(Kushal's|his) (part|role|share)\b|\bprimary owner\b|\bon (hardware|firmware)\b/i);
      // The site speaks as Kushal. On a team project the first person may say he was on the team, never which part was his.
      if (project.team) {
        expect(text, text).not.toMatch(
          /\bI( also)? (built|wrote|owned|led|designed|developed|trained|scored|chose|used|handled|made|programmed)\b|\bmy (part|role|share)\b/,
        );
      }
    }
  });

  it("speaks as Kushal outside the chip notes, which stay third person for Chip", () => {
    const page = prose(project).filter((text) => !project.chipNotes.includes(text));
    for (const text of page) expect(text, text).not.toMatch(/\bKushal\b|\b(he|his|him)\b/i);
  });

  it("contains no contact details", () => {
    const text = prose(project).join("\n");
    expect(text).not.toMatch(/[\w.+-]+@[\w-]+\.[a-z]{2,}/i);
    expect(text).not.toMatch(/(\+91[\s-]?)?\b[6-9]\d{4}[\s-]?\d{5}\b/);
  });

  it("names no racing teams, drivers or events", () => {
    const text = prose(project).join("\n");
    expect(text).not.toMatch(
      /\b(Ferrari|McLaren|Red Bull|Mercedes|Aston Martin|Alpine|Haas|Sauber|Williams|Racing Bulls|Verstappen|Hamilton|Leclerc|Norris|Piastri|Russell|Sainz|Alonso|Grand Prix|Formula (1|One)|FIA|Monaco|Monza|Silverstone)\b/,
    );
  });
});

describe("known traps in the sources", () => {
  const all = (slug: ProjectSlug) => prose(projectBySlug[slug]).join("\n");

  it("shows no unconfirmed F1 model metrics", () => {
    const f1 = projectBySlug["f1-race-predictor"];
    expect(all("f1-race-predictor")).not.toMatch(/\bMAE\b|R²|\bR2\b|\bR\^2\b/);
    for (const metric of f1.metrics) expect(metric.value).not.toMatch(/^(2\.5|0\.75|2\.8|3\.2|0\.70|3\.5)$/);
    expect(f1.video).toBeUndefined();
  });

  it("does not list FastAPI for ScamShield", () => {
    expect(projectBySlug.scamshield.stack.join(" ")).not.toMatch(/fastapi/i);
  });

  it("does not claim DetectAI trained its own classifiers", () => {
    expect(all("detectai")).not.toMatch(/custom[- ]trained|trained (its|our) own classifiers? (for|on)/i);
    expect(projectBySlug.detectai.chipNotes.join(" ")).toMatch(/did not train classifiers/);
  });

  it("never calls the G2P write-up published", () => {
    for (const text of prose(projectBySlug.g2p)) {
      if (/\bpublished\b/i.test(text)) expect(text).toMatch(/\bno published\b|\bnot been published\b/i);
    }
  });

  it("uses the district count the live Aadhaar dashboard shows", () => {
    expect(all("aadhaar-nexus")).not.toMatch(/\b645\b|\b639\b/);
    const districts = projectBySlug["aadhaar-nexus"].metrics.find((metric) => metric.label === "Districts scored");
    expect(districts?.value).toBe("824");
  });

  it("credits the teams as team projects", () => {
    const teamProjects: ProjectSlug[] = ["halo", "g2p", "detectai", "hls-monitor"];
    for (const slug of teamProjects) expect(projectBySlug[slug].team?.note, slug).toMatch(/^Team (capstone )?project\b/);
    expect(projectBySlug.halo.team?.note).toMatch(/Hemanth Raj MV/);
    expect(projectBySlug.halo.team?.note).toMatch(/Rohan R/);
    expect(projectBySlug.g2p.team?.note).toMatch(/Samsung R&D/);
    expect(projectBySlug["hls-monitor"].team?.note).toMatch(/Amagi/);
    expect(projectBySlug.detectai.team?.note).toMatch(/Rohan R/);
  });
});
