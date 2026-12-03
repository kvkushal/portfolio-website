"use client";

import Image from "next/image";
import Link from "next/link";
import { useId, useState } from "react";
import { chapterById } from "@/content/chapters";
import { experience } from "@/content/experience";
import { profile } from "@/content/profile";
import type { ExperienceItem } from "@/content/types";
import { ArrowRight } from "@/components/icons";
import { textLinkClass } from "@/components/ui";
import { chapterElementId } from "@/lib/ActionRouter";
import { SignalText } from "@/lib/motion/SignalText";
import { cn } from "@/lib/utils";
import { Grid } from "../Grid";

/**
 * Experience: one card per internship, newest first and impact first. Each
 * card opens with three numbers from its resume bullets, then the bullets
 * and the stack. Leadership and awards stay folded behind the DSync row.
 */

interface Impact {
  value: string;
  unit?: string;
  /** What the number measures, in plain words. */
  label: string;
}

/** Headline numbers per role, each taken from a resume bullet in src/content/experience.ts. */
const IMPACT: Readonly<Record<string, readonly Impact[]>> = {
  amazon: [
    { value: "0", unit: "failed requests", label: "Live payments migration, with 0 minutes of outage" },
    { value: "50K–120K", label: "GDPR deletion requests handled a day" },
    { value: "34 of 65", label: "Alarms per stage that watched missing metrics, rebuilt on real ones" },
  ],
  samsung: [
    { value: "0.03", unit: "%", label: "Phoneme error rate on 5,476 test words in 3 languages" },
    { value: "31.6", unit: "%", label: "Fewer phoneme classes, 57 folded into 39" },
    { value: "6", unit: "models", label: "Voices compared on 176 utterances, no significant quality change" },
  ],
};

const ORDER = ["amazon", "samsung"] as const;
const jobs = ORDER.map((id) => experience.find((e) => e.id === id)).filter((j): j is ExperienceItem => Boolean(j));

export function Experience({ full, still }: { full: boolean; still?: string }) {
  const baseId = useId();
  const chapter = chapterById.experience;

  return (
    <section
      id={chapterElementId("experience")}
      aria-labelledby={`${baseId}-title`}
      className={cn("relative", full ? "pt-[45vh] pb-[30vh]" : "border-t border-rule")}
    >
      <Grid className={full ? "" : "py-20 md:py-28"}>
        <div
          className={cn(
            "col-span-full",
            full && "rounded-xs border border-rule bg-night/92 px-5 py-8 sm:px-8 md:px-10 md:py-12",
          )}
        >
          <p className="label flex items-center gap-3 text-ash">
            <span className="text-signal">{chapter.label}</span>
            <span aria-hidden="true" className="h-px w-8 bg-rule-strong" />
            <span>{chapter.kicker}</span>
          </p>
          <h2 id={`${baseId}-title`} className="mt-4 text-headline font-semibold text-paper">
            <SignalText text="Experience" />
          </h2>
          <p className="mt-5 max-w-[60ch] text-[1.125rem] leading-[1.6] text-mist">
            Two internships in 2026: speech models at Samsung R&amp;D, then Shop with Points at Amazon, where I launched
            a feature and moved a live payments service without a single failed request.
          </p>

          {!full && still ? (
            <figure className="relative mt-10 aspect-[21/9] overflow-hidden rounded-xs border border-rule">
              <Image src={still} alt="" fill sizes="(min-width: 1024px) 75vw, 100vw" className="object-cover" />
            </figure>
          ) : null}

          <div className="mt-10 grid gap-6 md:mt-12">
            {jobs.map((job) => (
              <RoleCard key={job.id} job={job} />
            ))}
            <LeadershipRow />
          </div>
        </div>
      </Grid>
    </section>
  );
}

function RoleCard({ job }: { job: ExperienceItem }) {
  const titleId = useId();
  const impact = IMPACT[job.id] ?? [];
  return (
    <article
      aria-labelledby={titleId}
      className="grid gap-x-10 gap-y-8 rounded-xs border border-rule bg-night p-6 md:p-8 lg:grid-cols-12"
    >
      <header className="lg:col-span-4">
        <p className="label text-signal">{job.org}</p>
        <h3
          id={titleId}
          className="mt-3 text-[clamp(1.5rem,2.2vw,1.875rem)] leading-[1.15] font-semibold tracking-[-0.02em] text-paper"
        >
          {job.role}
        </h3>
        <p className="mt-2 text-[1.0625rem] leading-snug text-mist">{job.team}</p>
        <p className="mt-4 font-mono text-[0.9375rem] text-ash">{job.periodLabel}</p>
        <ul aria-label="Stack" className="mt-6 flex flex-wrap gap-1.5">
          {job.tags.map((t) => (
            <li key={t} className="rounded-xs border border-rule px-2 py-1 font-mono text-[0.75rem] text-mist">
              {t}
            </li>
          ))}
        </ul>
        {job.project ? (
          <Link href={`/work/${job.project}`} className={cn(textLinkClass, "mt-6 inline-flex items-center gap-2 text-[0.9375rem]")}>
            The G2P case study
            <ArrowRight />
          </Link>
        ) : null}
      </header>

      <div className="min-w-0 lg:col-span-8">
        {impact.length ? (
          <dl className="grid gap-px overflow-hidden rounded-xs border border-rule bg-rule sm:grid-cols-3">
            {impact.map((m) => (
              <div key={m.label} className="flex flex-col bg-night p-4 md:p-5">
                {/* The label comes first for screen readers; the number shows first. */}
                <dt className="order-2 mt-2.5 text-[0.9375rem] leading-snug text-mist">{m.label}</dt>
                <dd className="order-1 flex flex-wrap items-baseline gap-x-1.5">
                  <span className="font-mono text-[clamp(1.75rem,2.6vw,2.25rem)] leading-none text-paper tabular">{m.value}</span>
                  {m.unit ? <span className="font-mono text-[0.9375rem] text-mist">{m.unit}</span> : null}
                </dd>
              </div>
            ))}
          </dl>
        ) : null}
        <ul className="mt-7 grid gap-3.5">
          {job.bullets.map((b) => (
            <li key={b.slice(0, 40)} className="relative pl-5 text-[1.0625rem] leading-[1.6] text-paper/90">
              <span aria-hidden="true" className="absolute top-[0.62em] left-0 size-1.5 bg-signal" />
              {b}
            </li>
          ))}
        </ul>
      </div>
    </article>
  );
}

/** DSync, collapsed: the other leadership roles and the awards open from it. */
function LeadershipRow() {
  const [open, setOpen] = useState(false);
  const id = useId();
  const dsync = profile.leadership.find((l) => l.org.startsWith("DSync"));
  if (!dsync) return null;
  const others = profile.leadership.filter((l) => l !== dsync);

  return (
    <section aria-labelledby={`${id}-title`} className="rounded-xs border border-rule bg-night">
      <h3 id={`${id}-title`}>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={`${id}-panel`}
          onClick={() => setOpen((v) => !v)}
          className="group flex w-full flex-wrap items-end justify-between gap-x-8 gap-y-4 p-6 text-left md:p-8"
        >
          <span className="min-w-0">
            <span className="label block text-signal">Leadership</span>
            <span className="mt-3 block text-[clamp(1.25rem,1.8vw,1.5rem)] leading-snug font-semibold text-paper">
              {dsync.role}, {dsync.org}
            </span>
            <span className="mt-2 block font-mono text-[0.9375rem] text-ash">{dsync.periodLabel}</span>
          </span>
          <span className="label inline-flex items-center gap-2 text-mist transition-colors group-hover:text-paper">
            {open ? "Hide" : "Leadership and awards"}
            <span aria-hidden="true" className={cn("inline-block transition-transform duration-300", open && "rotate-180")}>
              ▾
            </span>
          </span>
        </button>
      </h3>
      <div id={`${id}-panel`} hidden={!open} className="border-t border-rule px-6 pt-6 pb-8 md:px-8">
        <p className="max-w-[62ch] text-[1.0625rem] leading-[1.6] text-paper/90">{dsync.note}</p>
        <div className="mt-8 grid gap-8 md:grid-cols-2">
          <div>
            <h4 className="label text-ash">Also at BMSCE</h4>
            <ul className="mt-4 grid gap-5">
              {others.map((l) => (
                <li key={`${l.role}-${l.org}`}>
                  <p className="text-[1.0625rem] leading-snug text-paper">
                    {l.role}, {l.org}
                  </p>
                  <p className="mt-1 font-mono text-sm text-ash">{l.periodLabel}</p>
                  <p className="mt-2 text-[0.9375rem] leading-relaxed text-mist">{l.note}</p>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h4 className="label text-ash">Awards</h4>
            <ul className="mt-4 grid gap-4">
              {profile.awards.map((a) => (
                <li key={a} className="text-[1.0625rem] leading-snug text-paper">
                  {a}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}
