"use client";

import Image from "next/image";
import { useId } from "react";
import { chapterById } from "@/content/chapters";
import { profile } from "@/content/profile";
import { chapterElementId } from "@/lib/ActionRouter";
import { SignalText } from "@/lib/motion/SignalText";
import { cn } from "@/lib/utils";
import { Grid } from "../Grid";
import { SkillsBoard } from "./ProfileBoard";

/**
 * About: a short first-person bio, education at a glance and the skills
 * board. On the full tier it is a card over the left of the frame so the
 * garage stays visible on the right; on the lite tier it is a plain section.
 */
export function About({ full, still }: { full: boolean; still?: string }) {
  const baseId = useId();
  const chapter = chapterById.about;
  const e = profile.education;

  return (
    <section
      id={chapterElementId("about")}
      aria-labelledby={`${baseId}-title`}
      className={cn("relative", full ? "pt-[40vh] pb-[30vh]" : "border-t border-rule")}
    >
      <Grid className={full ? "" : "py-20 md:py-28"}>
        <div
          className={cn(
            "col-span-full",
            full && "rounded-xs border border-rule bg-night/92 px-5 py-8 sm:px-8 md:px-10 md:py-10 xl:col-span-8",
          )}
        >
          <p className="label flex items-center gap-3 text-ash">
            <span className="text-signal">{chapter.label}</span>
            <span aria-hidden="true" className="h-px w-8 bg-rule-strong" />
            <span>{chapter.kicker}</span>
          </p>
          <h2 id={`${baseId}-title`} className="mt-4 font-serif text-[clamp(2.75rem,5vw,4.5rem)] leading-none text-paper italic">
            <SignalText text="About me" />
          </h2>

          {/* The facts sit in one row under the heading, so the bio runs full width with no empty column beside it. */}
          <dl className="mt-8 grid gap-px overflow-hidden rounded-xs border border-rule bg-rule sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
            <div className="bg-night p-4">
              <dt className="label text-ash">Education</dt>
              <dd className="mt-2 text-[0.9375rem] leading-snug text-paper">
                {e.degree}
                <span className="mt-1 block text-mist">{e.school}</span>
              </dd>
            </div>
            <div className="bg-night p-4">
              <dt className="label text-ash">Graduating</dt>
              <dd className="mt-2 font-mono text-2xl leading-none text-paper tabular">{e.graduation}</dd>
            </div>
            <div className="bg-night p-4">
              <dt className="label text-ash">Based in</dt>
              <dd className="mt-2 text-[0.9375rem] leading-snug text-paper">{profile.location}</dd>
            </div>
          </dl>

          <div className="mt-8 grid gap-4">
            {profile.about.map((para) => (
              <p key={para.slice(0, 32)} className="max-w-[68ch] text-[1.0625rem] leading-[1.65] text-paper/90">
                {para}
              </p>
            ))}
          </div>

          <SkillsBoard className="mt-10" />

          {!full && still ? (
            <figure className="relative mt-10 aspect-[21/9] overflow-hidden rounded-xs border border-rule">
              <Image src={still} alt="" fill sizes="(min-width: 1024px) 75vw, 100vw" className="object-cover" />
            </figure>
          ) : null}
        </div>
      </Grid>
    </section>
  );
}
