import { chapters } from "@/content/chapters";
import { projectBySlug, projects } from "@/content/projects";
import type { PageAction } from "@/lib/actions";

/**
 * What the ⌘K palette offers, kept free of React so it can be tested: jumps to
 * chapters, case studies, page actions, and a few terminal commands.
 */

export type PaletteGroup = "Chapters" | "Case studies" | "Actions" | "Commands";

export type TerminalCommand = "ping" | "halo-demo" | "help" | "clear";

export type PaletteRun =
  | { kind: "action"; action: PageAction }
  | { kind: "sound"; on: boolean }
  | { kind: "terminal"; command: TerminalCommand };

export interface PaletteItem {
  id: string;
  group: PaletteGroup;
  label: string;
  /** Short text on the right: a P-number, a command, a state. */
  hint?: string;
  keywords: readonly string[];
  run: PaletteRun;
}

export const GROUP_ORDER: readonly PaletteGroup[] = ["Chapters", "Case studies", "Actions", "Commands"];

/** One item's kind, shown next to it in a filtered list where the group headings are gone. */
export const GROUP_SINGULAR: Readonly<Record<PaletteGroup, string>> = {
  Chapters: "Chapter",
  "Case studies": "Case study",
  Actions: "Action",
  Commands: "Command",
};

export function buildItems({ soundOn }: { soundOn: boolean }): PaletteItem[] {
  const items: PaletteItem[] = [];
  for (const c of chapters) {
    if (c.id === "boot") continue;
    items.push({
      id: `chapter-${c.id}`,
      group: "Chapters",
      label: c.label,
      hint: c.p ? `P${c.p}` : undefined,
      keywords: [c.kicker, "jump", "go", "chapter", c.id],
      run: { kind: "action", action: { type: "flyTo", chapter: c.id } },
    });
  }
  for (const p of projects) {
    items.push({
      id: `work-${p.slug}`,
      group: "Case studies",
      label: p.title,
      hint: `P${p.p}`,
      keywords: [p.kicker, "case study", "project", "work", p.slug, ...p.stack],
      run: { kind: "action", action: { type: "openProject", slug: p.slug } },
    });
  }
  items.push(
    {
      id: "resume",
      group: "Actions",
      label: "Open the resume",
      hint: "PDF",
      keywords: ["resume", "cv", "pdf"],
      run: { kind: "action", action: { type: "openResume" } },
    },
    {
      id: "radio",
      group: "Actions",
      label: "Open the team radio",
      hint: "Chip",
      keywords: ["radio", "chat", "chip", "ask", "question"],
      run: { kind: "action", action: { type: "openRadio" } },
    },
    {
      id: "contact",
      group: "Actions",
      label: "Contact me",
      hint: "Box, box",
      keywords: ["contact", "email", "message", "hire", "form", "kushal"],
      run: { kind: "action", action: { type: "openContact" } },
    },
    {
      id: "sound",
      group: "Actions",
      label: soundOn ? "Turn sound off" : "Turn sound on",
      hint: soundOn ? "On" : "Off",
      keywords: ["sound", "audio", "mute", "volume"],
      run: { kind: "sound", on: !soundOn },
    },
    {
      id: "cmd-ping",
      group: "Commands",
      label: "ping kushal",
      hint: "cmd",
      keywords: ["ping", "latency", "lora", "airtime"],
      run: { kind: "terminal", command: "ping" },
    },
    {
      id: "cmd-halo",
      group: "Commands",
      label: "halo --demo",
      hint: "cmd",
      keywords: ["halo", "demo", "fall", "mayday", "scenario"],
      run: { kind: "terminal", command: "halo-demo" },
    },
    {
      id: "cmd-help",
      group: "Commands",
      label: "help",
      hint: "cmd",
      keywords: ["help", "commands", "?"],
      run: { kind: "terminal", command: "help" },
    },
  );
  return items;
}

const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "");

/**
 * Items matching every word of the query, best first: label starts with the
 * query, then a word in the label starts with it, then anything else. An
 * empty query returns everything in group order.
 */
export function filterItems(items: readonly PaletteItem[], query: string): PaletteItem[] {
  const q = norm(query.trim());
  if (!q) return [...items].sort((a, b) => GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group));
  const words = q.split(/\s+/);
  const scored: { item: PaletteItem; score: number; index: number }[] = [];
  items.forEach((item, index) => {
    const label = norm(item.label);
    const hay = `${label} ${norm(item.hint ?? "")} ${item.keywords.map(norm).join(" ")}`;
    if (!words.every((w) => hay.includes(w))) return;
    let score = 3;
    if (label.startsWith(q)) score = 0;
    else if (label.split(/[\s·.-]+/).some((w) => w.startsWith(words[0]))) score = 1;
    else if (label.includes(q)) score = 2;
    scored.push({ item, score, index });
  });
  scored.sort((a, b) => a.score - b.score || a.index - b.index);
  return scored.map((s) => s.item);
}

/** A typed line that is a command, or null. */
export function parseCommand(input: string): TerminalCommand | null {
  const s = norm(input.trim()).replace(/\s+/g, " ");
  if (s === "ping" || s === "ping kushal" || s.startsWith("ping kushal ")) return "ping";
  if (s === "halo --demo" || s === "halo demo" || s === "halo -d") return "halo-demo";
  if (s === "help" || s === "?" || s === "--help") return "help";
  if (s === "clear" || s === "cls") return "clear";
  return null;
}

/** HALO's airtime per LoRa packet, from content. */
function airtime(): { value: string; unit: string; label: string } {
  const m = projectBySlug.halo.metrics.find((x) => x.label === "LoRa airtime per packet") ?? projectBySlug.halo.metrics[0];
  return { value: m.value, unit: m.unit ?? "", label: m.label };
}

/** Milliseconds between ping replies: one HALO packet's time on air. */
export function pingIntervalMs(): number {
  const n = Number(airtime().value);
  return Number.isFinite(n) && n > 0 ? n : 370;
}

export function pingReply(seq: number): string {
  const a = airtime();
  return `64 bytes from kushal: icmp_seq=${seq} time=${a.value} ${a.unit}`.trimEnd();
}

export function pingFooter(): string {
  const a = airtime();
  return `# HALO, ${a.label}: ${a.value} ${a.unit}`.trimEnd();
}

export const HELP_LINES: readonly string[] = [
  "ping kushal    replies arrive one HALO LoRa packet's airtime apart",
  "halo --demo    replay a fall on the HALO command center",
  "clear          clear this log",
  "help           show this list",
  "Type a chapter or project name to jump to it.",
];
