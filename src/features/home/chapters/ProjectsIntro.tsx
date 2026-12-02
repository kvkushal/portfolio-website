"use client";

import Image from "next/image";
import Link from "next/link";
import { useId, type CSSProperties } from "react";
import { chapterById } from "@/content/chapters";
import { PROJECT_CATEGORIES } from "@/content/projectCategories";
import { projects } from "@/content/projects";
import { chapterElementId } from "@/lib/ActionRouter";
import { SignalText } from "@/lib/motion/SignalText";
import { cn } from "@/lib/utils";
import { Grid } from "../Grid";
import { FULL_SECTION_VH } from "../layout";

/**
 * Projects: the section intro before P1. Says how many there are and how they
 * group, and links to the full list at /work. On the full tier the camera
 * swings from the pit wall to the bench while this is on screen.
 */
export function ProjectsIntro({ full, still }: { full: boolean; still?: string }) {
  const baseId = useId();
  const chapter = chapterById.projects;
  const style: CSSProperties | undefined = full ? { height: `${FULL_SECTION_VH.projects}vh` } : undefined;

  return (
    <section
      id={chapterElementId("projects")}
      aria-labelledby={`${baseId}-title`}
      className={cn("relative", !full && "border-t border-rule")}
      style={style}
    >
      <div className={cn(full && "pointer-events-none sticky top-0 flex h-svh items-start pt-[14vh]")}>
        <Grid className={cn("w-full", !full && "py-20 md:py-28")}>
          <div className={cn("pointer-events-auto col-span-full md:col-span-10 xl:col-span-7", full && "rounded-xs border border-rule bg-night/88 px-5 py-8 sm:px-8 md:px-10")}>
            <p className="label flex items-center gap-3 text-ash">
              <span className="text-signal">{chapter.label}</span>
              <span aria-hidden="true" className="h-px w-8 bg-rule-strong" />
              <span>{chapter.kicker}</span>
            </p>
            <h2 id={`${baseId}-title`} className="mt-4 font-serif text-[clamp(2.75rem,5vw,4.5rem)] leading-none text-paper italic">
              <SignalText text="Projects" />
            </h2>
            <p className="mt-6 max-w-[56ch] text-[1.0625rem] leading-[1.65] text-paper/90">
              {projects.length} projects, sorted into the groups below. Each one opens into a case study with its architecture, numbers and trade-offs.
            </p>
            <ul className="mt-7 grid gap-px overflow-hidden rounded-xs border border-rule bg-rule sm:grid-cols-3">
              {PROJECT_CATEGORIES.map((c) => (
                <li key={c.id} className="bg-night p-4">
                  <p className="label text-ash">{c.label}</p>
                  <p className="mt-2 text-sm leading-relaxed text-paper">
                    {c.slugs.map((slug) => projects.find((p) => p.slug === slug)?.title).filter(Boolean).join(" · ")}
                  </p>
                </li>
              ))}
            </ul>
            <Link href="/work" className="label mt-7 inline-flex items-center gap-2 text-signal hover:text-paper">
              All projects on one page <span aria-hidden="true">→</span>
            </Link>
          </div>
        </Grid>
      </div>
      {!full && still ? (
        <Grid className="pb-16">
          <figure className="relative col-span-full aspect-[21/9] overflow-hidden rounded-xs border border-rule">
            <Image src={still} alt="" fill sizes="(min-width: 1024px) 75vw, 100vw" className="object-cover" />
          </figure>
        </Grid>
      ) : null}
    </section>
  );
}
