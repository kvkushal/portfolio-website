"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { PROJECT_CATEGORIES } from "@/content/projectCategories";
import { projects } from "@/content/projects";
import type { Project } from "@/content/types";
import { ProjectMiniViz } from "@/features/projects/mini/ProjectMiniViz";
import { ProjectSceneMode } from "@/features/projects/page/ProjectSceneMode";
import { ProjectTitleTransition, ProjectVizTransition } from "@/features/projects/transitions";
import { track } from "@/lib/telemetry";
import { cn } from "@/lib/utils";

type Filter = "all" | (typeof PROJECT_CATEGORIES)[number]["id"];

const LINK_LABEL: Partial<Record<Project["links"][number]["kind"], string>> = {
  github: "GitHub",
  live: "Live",
  apk: "APK",
  demo: "Demo",
};

/** The Projects page: every project as a card, filterable by category. */
export function WorkIndex() {
  const [filter, setFilter] = useState<Filter>("all");
  const shown = useMemo(() => {
    if (filter === "all") return projects;
    const slugs = PROJECT_CATEGORIES.find((c) => c.id === filter)?.slugs ?? [];
    return projects.filter((p) => slugs.includes(p.slug));
  }, [filter]);

  const filters: { id: Filter; label: string; count: number }[] = [
    { id: "all", label: "All", count: projects.length },
    ...PROJECT_CATEGORIES.map((c) => ({ id: c.id as Filter, label: c.label, count: c.slugs.length })),
  ];

  return (
    <main className="min-h-dvh px-5 pt-28 pb-24 sm:px-8 lg:pr-12 lg:pl-[calc(var(--tower-w,13.5rem)+2.5rem)]">
      <ProjectSceneMode />
      <header className="max-w-[60rem]">
        <p className="label text-ash">
          <span className="text-signal">Projects</span> · P1 to P{projects.length}
        </p>
        <h1 className="mt-4 font-serif text-[clamp(3rem,7vw,6rem)] leading-[0.95] text-paper italic">Projects</h1>
        <p className="mt-6 max-w-[58ch] text-[1.0625rem] leading-[1.65] text-paper/90">
          Every project on one page. Filter by category, or open a card for its case study.
        </p>
      </header>

      <div role="group" aria-label="Filter projects by category" className="mt-10 flex flex-wrap gap-2">
        {filters.map((f) => (
          <button
            key={f.id}
            type="button"
            aria-pressed={filter === f.id}
            onClick={() => {
              setFilter(f.id);
              track("projects_filter", { filter: f.id });
            }}
            className={cn(
              "label rounded-xs border px-3 py-2 transition-colors",
              filter === f.id ? "border-signal text-paper" : "border-rule text-mist hover:border-rule-strong hover:text-paper",
            )}
          >
            {f.label} <span className="text-ash tabular">{f.count}</span>
          </button>
        ))}
      </div>

      <ul className="mt-8 grid gap-px overflow-hidden rounded-xs border border-rule bg-rule md:grid-cols-2 2xl:grid-cols-3" aria-live="polite">
        {shown.map((p) => (
          <li key={p.slug} className="group relative flex flex-col bg-night p-5 transition-colors hover:bg-panel md:p-6">
            <div className="flex items-baseline justify-between gap-4">
              <p className="label text-signal tabular">P{p.p}</p>
              <p className="label text-right text-ash">{p.kicker}</p>
            </div>
            <ProjectVizTransition slug={p.slug}>
              <div className="mt-5 h-36 overflow-hidden rounded-xs border border-rule bg-panel/60">
                <ProjectMiniViz slug={p.slug} className="h-full w-full" />
              </div>
            </ProjectVizTransition>
            <ProjectTitleTransition slug={p.slug}>
              <h2 className="mt-5 text-2xl leading-tight font-semibold tracking-[-0.02em] text-paper">
                <Link href={`/work/${p.slug}`} className="after:absolute after:inset-0 focus-visible:outline-none">
                  {p.title}
                </Link>
              </h2>
            </ProjectTitleTransition>
            <p className="mt-3 text-[0.9375rem] leading-relaxed text-mist">{p.oneLiner}</p>
            <p className="label mt-4 text-ash">{p.award ?? p.context}</p>
            <div className="relative z-10 mt-auto flex flex-wrap items-center gap-x-4 gap-y-2 pt-5">
              <span className="label text-paper group-hover:text-signal">Case study →</span>
              {p.links
                .filter((l) => LINK_LABEL[l.kind])
                .map((l) => (
                  <a
                    key={l.href}
                    href={l.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="label text-mist hover:text-paper"
                  >
                    {LINK_LABEL[l.kind]} ↗<span className="visually-hidden"> (opens in a new tab)</span>
                  </a>
                ))}
            </div>
          </li>
        ))}
      </ul>
    </main>
  );
}
