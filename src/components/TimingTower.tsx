"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { chapters } from "@/content/chapters";
import { projects } from "@/content/projects";
import type { Chapter } from "@/content/types";
import { TOWER_WIDTH } from "@/features/home/layout";
import { useHomeRailActive } from "@/features/home/railStore";
import { dispatch } from "@/lib/actions";
import { chapterElementId } from "@/lib/ActionRouter";
import { useSite, type SceneIssue } from "@/lib/store";
import { cn } from "@/lib/utils";
import { SearchIcon } from "./icons";
import { QuickLinks } from "./QuickLinks";
import { SoundToggle } from "./SoundToggle";
import { usePaletteShortcut } from "./usePaletteShortcut";

const ROWS: readonly Chapter[] = chapters.filter((c) => c.id !== "boot");
const pad2 = (n: number) => String(n).padStart(2, "0");

/**
 * Left-edge chapter navigation in the style of a timing tower: P-numbers for
 * the projects, the current chapter marked with an orange bar and a line that
 * fills as you scroll through it. Clicking a row flies the camera there (the
 * flyTo page action). On phones it collapses to a top bar with the current
 * chapter and a menu. Away from the home page it lists Home, the case studies
 * and the Lab.
 */
export function TimingTower() {
  const pathname = usePathname();
  const homeRail = useHomeRailActive();
  // The pathname covers the server render; the rail flag covers previews that mount the home elsewhere.
  const onHome = pathname === "/" || homeRail;
  const progressRef = useRef<HTMLDivElement>(null);

  // Only the home page boots; everywhere else the garage is already lit.
  useEffect(() => {
    if (pathname !== "/" && !useSite.getState().bootDone) useSite.getState().setBootDone(true);
  }, [pathname]);

  // Scroll progress drives CSS variables, not React renders.
  useEffect(() => {
    const el = progressRef.current;
    if (!el) return;
    const apply = (chapterProgress: number, railProgress: number) => {
      el.style.setProperty("--chapter-progress", chapterProgress.toFixed(4));
      el.style.setProperty("--rail-progress", railProgress.toFixed(4));
    };
    const s = useSite.getState();
    apply(s.chapterProgress, s.railProgress);
    return useSite.subscribe((st, prev) => {
      if (st.chapterProgress !== prev.chapterProgress || st.railProgress !== prev.railProgress) {
        apply(st.chapterProgress, st.railProgress);
      }
    });
  }, []);

  // While a boot plays, home.css hides .kv-tower (keyed off the attribute the
  // boot's inline script sets before the first paint), then fades it in.
  return (
    <div ref={progressRef} className="contents">
      <DesktopTower onHome={onHome} pathname={pathname} />
      <PhoneBar onHome={onHome} pathname={pathname} />
    </div>
  );
}

interface TowerProps {
  onHome: boolean;
  pathname: string;
}

/* ------------------------------------------------------------------ */
/* Desktop                                                             */
/* ------------------------------------------------------------------ */

function DesktopTower({ onHome, pathname }: TowerProps) {
  const shortcut = usePaletteShortcut();
  const chapter = useSite((s) => s.chapter);
  const lap = Math.max(1, ROWS.findIndex((c) => c.id === chapter) + 1);

  return (
    <nav
      aria-label={onHome ? "Chapters" : "Site"}
      className="kv-tower fixed top-4 left-4 hidden lg:block"
      style={{ zIndex: "var(--z-nav)", width: TOWER_WIDTH }}
    >
      <div className="overflow-hidden rounded-xs border border-rule bg-night/88">
        <div className="flex items-center justify-between gap-2 border-b border-rule py-2 pr-2 pl-3">
          {onHome ? (
            <p className="label text-ash tabular">
              Lap <span className="text-paper">{pad2(lap)}</span>/{pad2(ROWS.length)}
            </p>
          ) : (
            <Link href="/" className="label text-paper transition-colors hover:text-signal">
              Kushal KV
            </Link>
          )}
          <button
            type="button"
            onClick={() => useSite.getState().setPaletteOpen(true)}
            aria-keyshortcuts="Meta+K Control+K"
            className="label rounded-xs border border-rule px-1.5 py-1 text-ash transition-colors hover:border-rule-strong hover:text-paper"
          >
            {shortcut}
            <span className="visually-hidden"> opens the command palette</span>
          </button>
        </div>

        {onHome ? <ChapterRows /> : <SiteRows pathname={pathname} />}

        <div className="border-t border-rule px-3 py-2.5">
          <QuickLinks />
        </div>
        <div className="border-t border-rule px-3 py-2.5">
          <SoundToggle />
        </div>
        <SceneIssueNote />
      </div>
    </nav>
  );
}

function Row({
  code,
  label,
  active,
  href,
  onClick,
  onNavigate,
  progress,
  indent = false,
}: {
  code: ReactNode;
  label: string;
  active: boolean;
  href: string;
  /** In-page rows: handle the click (flyTo) instead of navigating. */
  onClick?: (e: MouseEvent<HTMLAnchorElement>) => void;
  /** Route rows: called as the link navigates (closes the phone menu). */
  onNavigate?: () => void;
  progress?: boolean;
  /** Project rows sit one step in under the "Projects" row. */
  indent?: boolean;
}) {
  const className = cn(
    "group relative grid h-[1.875rem] grid-cols-[2.25rem_minmax(0,1fr)] items-center pr-3 transition-colors duration-200",
    indent && "pl-3",
    active ? "bg-panel-2 text-paper" : "text-mist hover:bg-panel hover:text-paper",
  );
  const inner = (
    <>
      <span aria-hidden="true" className={cn("absolute inset-y-0 left-0 w-[3px] transition-colors", active ? "bg-signal" : "bg-transparent")} />
      <span className={cn("label pl-3 tabular transition-colors", active ? "text-signal" : "text-ash group-hover:text-mist")}>{code}</span>
      <span className="label truncate">{label}</span>
      {active && progress ? (
        <span
          aria-hidden="true"
          className="absolute bottom-0 left-0 h-px bg-signal/80"
          style={{ width: "calc(var(--chapter-progress, 0) * 100%)" }}
        />
      ) : null}
    </>
  );
  return (
    <li>
      {onClick ? (
        <a href={href} onClick={onClick} aria-current={active ? "location" : undefined} className={className}>
          {inner}
        </a>
      ) : (
        <Link href={href} onClick={onNavigate} aria-current={active ? "page" : undefined} className={className}>
          {inner}
        </Link>
      )}
    </li>
  );
}

function ChapterRows({ onPick }: { onPick?: () => void }) {
  const chapter = useSite((s) => s.chapter);
  return (
    <ol className="py-1">
      {ROWS.map((c) => (
        <Row
          indent={Boolean(c.p)}
          key={c.id}
          code={c.p ? `P${c.p}` : "—"}
          label={c.label}
          active={c.id === chapter || (chapter === "boot" && c.id === "hero")}
          progress
          href={`/#${chapterElementId(c.id)}`}
          onClick={(e) => {
            e.preventDefault();
            onPick?.();
            dispatch({ type: "flyTo", chapter: c.id });
          }}
        />
      ))}
    </ol>
  );
}

function SiteRows({ pathname, onPick }: { pathname: string; onPick?: () => void }) {
  return (
    <div className="py-1">
      <ol>
        <Row code="←" label="Home" active={pathname === "/"} href="/" onNavigate={onPick} />
        <Row code="—" label="All projects" active={pathname === "/work"} href="/work" onNavigate={onPick} />
      </ol>
      <p className="label px-3 pt-3 pb-1.5 text-ash">Projects</p>
      <ol>
        {projects.map((p) => (
          <Row
            key={p.slug}
            code={`P${p.p}`}
            label={p.title}
            active={pathname === `/work/${p.slug}`}
            href={`/work/${p.slug}`}
            onNavigate={onPick}
          />
        ))}
      </ol>
      <ol className="mt-1 border-t border-rule pt-1">
        <Row code="—" label="Lab" active={pathname.startsWith("/lab")} href="/lab" onNavigate={onPick} />
      </ol>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Phones and small tablets                                            */
/* ------------------------------------------------------------------ */

function PhoneBar({ onHome, pathname }: TowerProps) {
  const [open, setOpen] = useState(false);
  const chapterId = useSite((s) => s.chapter);
  const panelId = useId();
  const barRef = useRef<HTMLElement>(null);
  const current = ROWS.find((c) => c.id === chapterId) ?? ROWS[0];

  // Close on Escape and on taps outside the bar.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const onDown = (e: PointerEvent) => {
      if (barRef.current && !barRef.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown);
    };
  }, [open]);

  return (
    <header
      ref={barRef}
      className="kv-tower fixed inset-x-0 top-0 border-b border-rule bg-night/92 lg:hidden"
      style={{ zIndex: "var(--z-nav)" }}
    >
      <div className="flex h-12 items-center justify-between gap-3 pr-2 pl-4">
        {onHome ? (
          <p className="label flex min-w-0 items-center gap-2 text-paper">
            <span className="text-signal tabular">{current.p ? `P${current.p}` : "—"}</span>
            <span className="truncate">{current.label}</span>
          </p>
        ) : (
          <Link href="/" className="label text-paper">
            Kushal KV
          </Link>
        )}
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => useSite.getState().setPaletteOpen(true)}
            className="grid size-10 place-items-center rounded-xs text-mist transition-colors hover:text-paper"
          >
            <SearchIcon />
            <span className="visually-hidden">Open the command palette</span>
          </button>
          <button
            type="button"
            aria-expanded={open}
            aria-controls={panelId}
            onClick={() => setOpen((v) => !v)}
            className="label h-10 rounded-xs px-3 text-mist transition-colors hover:text-paper aria-expanded:text-paper"
          >
            {onHome ? "Chapters" : "Menu"}
          </button>
        </div>
      </div>
      {onHome ? (
        <span
          aria-hidden="true"
          className="absolute bottom-[-1px] left-0 h-px bg-signal"
          style={{ width: "calc(var(--rail-progress, 0) * 100%)" }}
        />
      ) : null}
      <div id={panelId} hidden={!open} className="max-h-[calc(100svh-3rem)] overflow-y-auto border-t border-rule bg-night pb-3">
        {onHome ? (
          <ChapterRows onPick={() => setOpen(false)} />
        ) : (
          <SiteRows pathname={pathname} onPick={() => setOpen(false)} />
        )}
        <div className="grid gap-3 px-3 pt-2">
          <QuickLinks />
          <SoundToggle />
        </div>
      </div>
    </header>
  );
}

const SCENE_ISSUE_TEXT: Record<SceneIssue, string> = {
  "webgl-off": "WebGL is turned off in this browser.",
  "software-gpu": "Hardware acceleration is off in this browser.",
  "scene-error": "The 3D scene failed to load.",
  "context-lost": "The browser reset its graphics.",
};

/** Says why a laptop that should get the 3D view is seeing the flat version. */
function SceneIssueNote() {
  const issue = useSite((s) => s.sceneIssue);
  if (!issue) return null;
  return (
    <div className="border-t border-rule px-3 py-2.5">
      <p className="label text-ash">3D view off</p>
      <p className="mt-1 text-[0.6875rem] leading-snug text-mist">{SCENE_ISSUE_TEXT[issue]}</p>
    </div>
  );
}
