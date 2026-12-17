"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState, type MouseEvent } from "react";
import { profile } from "@/content/profile";
import { projects } from "@/content/projects";
import type { ChapterId } from "@/content/types";
import { useHomeRailActive } from "@/features/home/railStore";
import { dispatch } from "@/lib/actions";
import { chapterElementId } from "@/lib/ActionRouter";
import { useSite, type SceneIssue } from "@/lib/store";
import { cn } from "@/lib/utils";
import { SearchIcon } from "./icons";
import { QuickLinks } from "./QuickLinks";
import { SoundToggle } from "./SoundToggle";
import { buttonClass } from "./ui";
import { usePaletteShortcut } from "./usePaletteShortcut";

/**
 * The site header: the name on the left, the four sections in the middle
 * (Projects opens a list of all eight), and search, sound, profiles and the
 * resume on the right. Transparent over the hero, a soft blurred bar once the
 * page scrolls, and a thin progress line on the home page. On phones the
 * sections and links fold into a menu. The kv-tower class keeps it hidden
 * while the boot sequence plays (home.css).
 */

type NavId = "about" | "experience" | "projects" | "radio";

const NAV: readonly { id: NavId; label: string }[] = [
  { id: "about", label: "About" },
  { id: "experience", label: "Experience" },
  { id: "projects", label: "Projects" },
  { id: "radio", label: "Contact" },
];

const PROJECT_IDS = new Set<string>(projects.map((p) => p.slug));

/** The section a home chapter belongs to, for the active underline. */
function navFor(chapter: ChapterId): NavId | null {
  if (chapter === "about" || chapter === "experience" || chapter === "radio") return chapter;
  if (chapter === "projects" || PROJECT_IDS.has(chapter)) return "projects";
  return null;
}

/** Go to a home chapter: the camera flies there on the home page; elsewhere the router goes home first. */
function flyTo(chapter: ChapterId) {
  return (e: MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    dispatch({ type: "flyTo", chapter });
  };
}

export function SiteHeader() {
  const pathname = usePathname();
  const homeRail = useHomeRailActive();
  // The pathname covers the server render; the rail flag covers previews that mount the home elsewhere.
  const onHome = pathname === "/" || homeRail;
  const barRef = useRef<HTMLElement>(null);
  const [scrolled, setScrolled] = useState(false);

  // Only the home page boots; everywhere else the garage is already lit.
  useEffect(() => {
    if (pathname !== "/" && !useSite.getState().bootDone) useSite.getState().setBootDone(true);
  }, [pathname]);

  // Scroll progress drives a CSS variable, not React renders.
  useEffect(() => {
    const el = barRef.current;
    if (!el) return;
    const apply = (p: number) => el.style.setProperty("--rail-progress", p.toFixed(4));
    apply(useSite.getState().railProgress);
    return useSite.subscribe((s, prev) => {
      if (s.railProgress !== prev.railProgress) apply(s.railProgress);
    });
  }, []);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header
      ref={barRef}
      className={cn(
        "kv-tower fixed inset-x-0 top-0 border-b transition-[background-color,border-color] duration-300",
        scrolled ? "border-rule bg-night/80 backdrop-blur-md" : "border-transparent bg-transparent",
      )}
      style={{ zIndex: "var(--z-nav)" }}
    >
      <div className="flex h-14 items-center gap-6 px-5 sm:px-8 lg:h-16 lg:px-12">
        <Wordmark onHome={onHome} />
        <DesktopNav onHome={onHome} pathname={pathname} />
        <div className="ml-auto flex items-center gap-1 lg:gap-4">
          <DesktopTools />
          <PhoneMenu onHome={onHome} pathname={pathname} />
        </div>
      </div>
      {onHome ? (
        <span
          aria-hidden="true"
          className="absolute bottom-[-1px] left-0 h-px bg-signal"
          style={{ width: "calc(var(--rail-progress, 0) * 100%)" }}
        />
      ) : null}
    </header>
  );
}

function Wordmark({ onHome }: { onHome: boolean }) {
  return (
    <Link
      href="/"
      onClick={onHome ? flyTo("hero") : undefined}
      className="font-serif text-[1.375rem] leading-none whitespace-nowrap text-paper italic transition-colors hover:text-signal lg:text-[1.5rem]"
      style={{ letterSpacing: "-0.01em" }}
    >
      {profile.name}
      <span className="visually-hidden">, home</span>
    </Link>
  );
}

/* ------------------------------------------------------------------ */
/* Laptops                                                             */
/* ------------------------------------------------------------------ */

function DesktopNav({ onHome, pathname }: { onHome: boolean; pathname: string }) {
  const chapter = useSite((s) => s.chapter);
  const active = onHome ? navFor(chapter) : pathname.startsWith("/work") ? "projects" : null;
  return (
    <nav aria-label="Sections" className="ml-4 hidden lg:block">
      <ul className="flex items-center gap-1">
        {NAV.map((n) =>
          n.id === "projects" ? (
            <ProjectsMenu key={n.id} active={active === "projects"} onHome={onHome} />
          ) : (
            <li key={n.id}>
              <a
                href={`/#${chapterElementId(n.id)}`}
                onClick={flyTo(n.id)}
                aria-current={active === n.id ? "location" : undefined}
                className={navItemClass(active === n.id)}
              >
                {n.label}
                <Underline on={active === n.id} />
              </a>
            </li>
          ),
        )}
      </ul>
    </nav>
  );
}

function navItemClass(active: boolean): string {
  return cn(
    "relative inline-flex h-10 items-center gap-1.5 rounded-xs px-3 text-[0.9375rem] transition-colors",
    active ? "text-paper" : "text-mist hover:text-paper",
  );
}

function Underline({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "absolute inset-x-3 bottom-1 h-[2px] origin-left bg-signal transition-transform duration-300",
        on ? "scale-x-100" : "scale-x-0",
      )}
    />
  );
}

/** "Projects" opens a list of all eight; each flies to its chapter on the home page, or opens its case study elsewhere. */
function ProjectsMenu({ active, onHome }: { active: boolean; onHome: boolean }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const rootRef = useRef<HTMLLIElement>(null);
  const closeTimer = useRef(0);
  const hoverOpenedAt = useRef(0);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const onDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown);
    };
  }, [open]);

  const show = () => {
    window.clearTimeout(closeTimer.current);
    setOpen((v) => {
      if (!v) hoverOpenedAt.current = performance.now();
      return true;
    });
  };
  const hideSoon = () => {
    window.clearTimeout(closeTimer.current);
    closeTimer.current = window.setTimeout(() => setOpen(false), 180);
  };

  return (
    <li ref={rootRef} className="relative" onMouseEnter={show} onMouseLeave={hideSoon}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() =>
          // A mouse that just opened the menu by hovering would otherwise close it with the same click.
          setOpen((v) => (v && performance.now() - hoverOpenedAt.current < 500 ? true : !v))
        }
        className={navItemClass(active || open)}
      >
        Projects
        <span aria-hidden="true" className={cn("text-[0.7rem] text-ash transition-transform duration-200", open && "rotate-180")}>
          ▾
        </span>
        <Underline on={active} />
      </button>
      <div
        id={panelId}
        hidden={!open}
        className="absolute top-full left-0 mt-2 w-[26rem] overflow-hidden rounded-sm border border-rule bg-night/96 shadow-[0_30px_70px_-30px_rgb(0_0_0/0.9)] backdrop-blur-md"
      >
        <ul className="grid py-2">
          {projects.map((p) => (
            <li key={p.slug}>
              <a
                href={onHome ? `/#${chapterElementId(p.slug)}` : `/work/${p.slug}`}
                onClick={(e) => {
                  setOpen(false);
                  if (onHome) flyTo(p.slug)(e);
                }}
                className="group grid gap-0.5 px-4 py-2.5 transition-colors hover:bg-panel"
              >
                <span className="text-[0.9375rem] text-paper">{p.title}</span>
                <span className="text-[0.8125rem] text-mist transition-colors group-hover:text-paper/80">{p.kicker}</span>
              </a>
            </li>
          ))}
        </ul>
        <div className="flex items-center justify-between border-t border-rule px-4 py-3">
          <Link href="/work" onClick={() => setOpen(false)} className="text-[0.875rem] text-paper transition-colors hover:text-signal">
            All projects on one page →
          </Link>
          <Link href="/lab" onClick={() => setOpen(false)} className="text-[0.875rem] text-mist transition-colors hover:text-paper">
            Lab
          </Link>
        </div>
      </div>
    </li>
  );
}

function DesktopTools() {
  const shortcut = usePaletteShortcut();
  const github = profile.links.find((l) => l.kind === "github");
  const linkedin = profile.links.find((l) => l.kind === "linkedin");
  return (
    <div className="hidden items-center gap-4 lg:flex">
      <SceneIssueBadge />
      <button
        type="button"
        onClick={() => useSite.getState().setPaletteOpen(true)}
        aria-keyshortcuts="Meta+K Control+K"
        className="inline-flex h-9 items-center gap-2 rounded-xs border border-rule px-2.5 text-[0.8125rem] text-mist transition-colors hover:border-rule-strong hover:text-paper"
      >
        <SearchIcon />
        <span className="font-mono">{shortcut}</span>
        <span className="visually-hidden"> opens the command palette</span>
      </button>
      <SoundToggle plain />
      <ul className="flex items-center gap-4" aria-label="Profiles">
        {[github, linkedin].map((l) =>
          l ? (
            <li key={l.kind}>
              <a
                href={l.href}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[0.9375rem] text-mist transition-colors hover:text-paper"
              >
                {l.label}
                <span className="visually-hidden"> (opens in a new tab)</span>
              </a>
            </li>
          ) : null,
        )}
      </ul>
      <a href={profile.resumeHref} target="_blank" rel="noopener noreferrer" className={buttonClass("secondary", "h-9 px-3.5")}>
        Resume
        <span className="visually-hidden"> (PDF, opens in a new tab)</span>
      </a>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Phones and small tablets                                            */
/* ------------------------------------------------------------------ */

function PhoneMenu({ onHome, pathname }: { onHome: boolean; pathname: string }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const chapter = useSite((s) => s.chapter);
  const active = onHome ? navFor(chapter) : pathname.startsWith("/work") ? "projects" : null;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const pick = (id: ChapterId) => (e: MouseEvent<HTMLAnchorElement>) => {
    setOpen(false);
    flyTo(id)(e);
  };

  return (
    <div ref={rootRef} className="flex items-center gap-1 lg:hidden">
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
        className="h-10 rounded-xs px-3 text-[0.9375rem] text-mist transition-colors hover:text-paper aria-expanded:text-paper"
      >
        {open ? "Close" : "Menu"}
      </button>
      <div
        id={panelId}
        hidden={!open}
        className="fixed inset-x-0 top-14 max-h-[calc(100svh-3.5rem)] overflow-y-auto border-t border-rule bg-night px-5 pt-4 pb-8 sm:px-8"
      >
        <nav aria-label="Sections">
          <ul className="grid">
            {NAV.map((n) => (
              <li key={n.id}>
                <a
                  href={`/#${chapterElementId(n.id)}`}
                  onClick={pick(n.id)}
                  aria-current={active === n.id ? "location" : undefined}
                  className={cn(
                    "flex items-center justify-between border-b border-rule py-3.5 text-[1.25rem] transition-colors",
                    active === n.id ? "text-paper" : "text-mist hover:text-paper",
                  )}
                >
                  {n.label}
                  {active === n.id ? <span aria-hidden="true" className="size-1.5 bg-signal" /> : null}
                </a>
                {n.id === "projects" ? (
                  <ul className="grid gap-0.5 border-b border-rule py-2">
                    {projects.map((p) => (
                      <li key={p.slug}>
                        <a
                          href={onHome ? `/#${chapterElementId(p.slug)}` : `/work/${p.slug}`}
                          onClick={(e) => {
                            setOpen(false);
                            if (onHome) flyTo(p.slug)(e);
                          }}
                          className="block py-1.5 pl-4 text-[0.9375rem] text-mist transition-colors hover:text-paper"
                        >
                          {p.title}
                        </a>
                      </li>
                    ))}
                    <li>
                      <Link
                        href="/work"
                        onClick={() => setOpen(false)}
                        className="block py-1.5 pl-4 text-[0.9375rem] text-paper transition-colors hover:text-signal"
                      >
                        All projects on one page →
                      </Link>
                    </li>
                  </ul>
                ) : null}
              </li>
            ))}
          </ul>
        </nav>
        <div className="mt-6 grid gap-4">
          <QuickLinks />
          <SoundToggle plain />
          <SceneIssueBadge />
        </div>
      </div>
    </div>
  );
}

const SCENE_ISSUE_TEXT: Record<SceneIssue, string> = {
  "webgl-off": "WebGL is turned off in this browser.",
  "software-gpu": "Hardware acceleration is off in this browser.",
  "scene-error": "The 3D scene failed to load.",
  "context-lost": "The browser reset its graphics.",
};

/** Says why a laptop that should get the 3D view is seeing the flat version. */
function SceneIssueBadge() {
  const issue = useSite((s) => s.sceneIssue);
  if (!issue) return null;
  return (
    <p className="inline-flex items-center gap-2 rounded-xs border border-rule px-2.5 py-1.5 text-[0.8125rem] text-mist" title={SCENE_ISSUE_TEXT[issue]}>
      <span aria-hidden="true" className="size-1.5 rounded-full bg-mist" />
      3D view off
      <span className="visually-hidden">: {SCENE_ISSUE_TEXT[issue]}</span>
    </p>
  );
}
