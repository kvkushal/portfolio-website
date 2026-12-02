import { Fragment, type ReactNode } from "react";
import { profile } from "@/content/profile";
import { PROJECT_SLUGS } from "@/content/types";

/**
 * Renders model text as plain text. React escapes everything, so no HTML
 * from the model reaches the page. The only structure kept is paragraphs,
 * line breaks and simple lists; markdown markers are dropped. Links appear
 * only for an allowlist: Kushal's GitHub, LinkedIn and email, and a few
 * routes on this site.
 */

export type Block = { kind: "p"; lines: string[] } | { kind: "ul" | "ol"; items: string[] };

const BULLET = /^\s*[-*•]\s+(.*)$/u;
const NUMBERED = /^\s*\d{1,2}[.)]\s+(.*)$/u;

/** Remove markdown that small models add even when asked not to. */
export function stripMarkdown(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/__(.+?)__/g, "$1")
    .replace(/(^|[\s(])\*(\S(?:.*?\S)?)\*(?=[\s).,;:!?]|$)/gm, "$1$2")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^\s*```.*$/gm, "");
}

/** Split text into paragraphs and lists. */
export function toBlocks(text: string): Block[] {
  const blocks: Block[] = [];
  for (const chunk of stripMarkdown(text).split(/\n\s*\n/)) {
    const lines = chunk.split("\n").filter((line) => line.trim() !== "");
    let current: Block | null = null;
    for (const line of lines) {
      const bullet = BULLET.exec(line);
      const numbered = bullet ? null : NUMBERED.exec(line);
      const kind = bullet ? "ul" : numbered ? "ol" : "p";
      const content = (bullet?.[1] ?? numbered?.[1] ?? line).trim();
      if (current && current.kind === kind) {
        if (current.kind === "p") current.lines.push(content);
        else current.items.push(content);
        continue;
      }
      if (current) blocks.push(current);
      current = kind === "p" ? { kind, lines: [content] } : { kind, items: [content] };
    }
    if (current) blocks.push(current);
  }
  return blocks;
}

interface LinkRule {
  pattern: RegExp;
  href: (match: string) => string;
  external: boolean;
}

const github = profile.links.find((l) => l.kind === "github")?.href ?? "https://github.com/kvkushal";
const linkedin = profile.links.find((l) => l.kind === "linkedin")?.href ?? "https://www.linkedin.com/in/kushal-kv/";
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const bare = (url: string) => url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");

const LINK_RULES: LinkRule[] = [
  {
    pattern: new RegExp(escapeRe(profile.email)),
    href: () => `mailto:${profile.email}`,
    external: false,
  },
  {
    // github.com/kvkushal and its repositories.
    pattern: new RegExp(`(?:https?://)?(?:www\\.)?${escapeRe(bare(github))}(?:/[\\w-][\\w.-]*)?`),
    href: (m) => `https://${m.replace(/^https?:\/\//, "").replace(/^www\./, "")}`,
    external: true,
  },
  {
    pattern: new RegExp(`(?:https?://)?(?:www\\.)?${escapeRe(bare(linkedin))}/?`),
    href: () => linkedin,
    external: true,
  },
  {
    // Routes on this site.
    pattern: new RegExp(
      `(?<![\\w/.])(?:/work/(?:${PROJECT_SLUGS.join("|")})|/lab|${escapeRe(profile.resumeHref)})(?![\\w/-])`,
    ),
    href: (m) => m,
    external: false,
  },
];

/** Inline text with allowlisted links. */
export function renderInline(text: string, keyBase: string): ReactNode[] {
  const out: ReactNode[] = [];
  let rest = text;
  let n = 0;
  while (rest.length > 0) {
    let best: { index: number; match: string; rule: LinkRule } | null = null;
    for (const rule of LINK_RULES) {
      const m = rule.pattern.exec(rest);
      if (m && (best === null || m.index < best.index)) best = { index: m.index, match: m[0], rule };
    }
    if (!best) {
      out.push(rest);
      break;
    }
    // Leave trailing sentence punctuation outside the link.
    const match = best.match.replace(/[.,;:!?)]+$/, "");
    if (best.index > 0) out.push(rest.slice(0, best.index));
    const href = best.rule.href(match);
    const newTab = best.rule.external || href.endsWith(".pdf");
    out.push(
      <a
        key={`${keyBase}-a${n++}`}
        href={href}
        className="text-paper underline decoration-rule-strong underline-offset-[0.2em] transition-colors hover:decoration-signal"
        {...(newTab ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      >
        {match}
      </a>,
    );
    rest = rest.slice(best.index + match.length);
  }
  return out;
}

/** Paragraphs and lists for one answer. */
export function RadioText({ text, className }: { text: string; className?: string }) {
  const blocks = toBlocks(text);
  return (
    <div className={className}>
      {blocks.map((block, i) => {
        const key = `b${i}`;
        if (block.kind === "p") {
          return (
            <p key={key} className="[&:not(:first-child)]:mt-2.5">
              {block.lines.map((line, j) => (
                <Fragment key={`${key}-${j}`}>
                  {j > 0 ? <br /> : null}
                  {renderInline(line, `${key}-${j}`)}
                </Fragment>
              ))}
            </p>
          );
        }
        const List = block.kind;
        return (
          <List
            key={key}
            className={
              block.kind === "ul"
                ? "space-y-1 [&:not(:first-child)]:mt-2.5 [&>li]:relative [&>li]:pl-4 [&>li]:before:absolute [&>li]:before:content-[''] [&>li]:before:top-[0.7em] [&>li]:before:left-0.5 [&>li]:before:h-px [&>li]:before:w-2 [&>li]:before:bg-ash"
                : "list-decimal space-y-1 pl-5 marker:font-mono marker:text-ash [&:not(:first-child)]:mt-2.5"
            }
          >
            {block.items.map((item, j) => (
              <li key={`${key}-${j}`}>{renderInline(item, `${key}-${j}`)}</li>
            ))}
          </List>
        );
      })}
    </div>
  );
}
