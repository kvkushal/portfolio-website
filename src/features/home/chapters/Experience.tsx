"use client";

import Image from "next/image";
import Link from "next/link";
import { useId, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { chapterById } from "@/content/chapters";
import { experience } from "@/content/experience";
import { profile } from "@/content/profile";
import { LeadershipAwards } from "./ProfileBoard";
import { ArrowRight } from "@/components/icons";
import { textLinkClass } from "@/components/ui";
import { chapterElementId } from "@/lib/ActionRouter";
import { SignalText } from "@/lib/motion/SignalText";
import { cn } from "@/lib/utils";
import { Grid } from "../Grid";
import { datePosition, monthEnd, monthStart, parsePeriodLabel, yearCells } from "../stints";

/* ------------------------------------------------------------------ */
/* Data: everything comes from src/content                             */
/* ------------------------------------------------------------------ */

type StintId = "degree" | "dsync" | "samsung" | "amazon";
type Lane = "race" | "stints" | "club";

interface Stint {
  id: StintId;
  lane: Lane;
  /** Short name on the chart. */
  name: string;
  period: string;
  start: number;
  /** Where the solid part ends. For the degree that is "now"; the rest is drawn dashed. */
  end: number;
}

const samsung = experience.find((e) => e.id === "samsung");
const amazon = experience.find((e) => e.id === "amazon");
const dsync = profile.leadership.find((l) => l.org.startsWith("DSync"));
const degreePeriod = parsePeriodLabel(profile.education.periodLabel);
const dsyncPeriod = dsync ? parsePeriodLabel(dsync.periodLabel) : null;

function buildStints(): Stint[] {
  const out: Stint[] = [];
  if (degreePeriod) {
    out.push({
      id: "degree",
      lane: "race",
      name: profile.education.school.split(",")[0],
      period: `${profile.education.periodLabel}, graduating ${profile.education.graduation}`,
      start: monthStart(degreePeriod.start),
      end: 1,
    });
  }
  if (dsync && dsyncPeriod?.end) {
    out.push({
      id: "dsync",
      lane: "club",
      name: dsync.org.split(",")[0],
      period: dsync.periodLabel,
      start: monthStart(dsyncPeriod.start),
      end: monthEnd(dsyncPeriod.end),
    });
  }
  for (const e of [samsung, amazon]) {
    if (!e) continue;
    out.push({
      id: e.id,
      lane: "stints",
      // "Samsung R&D Institute India" is too long for a six-month bar; the panel has the full name.
      name: e.org.split(" ")[0],
      period: e.periodLabel,
      start: monthStart(e.start),
      end: monthEnd(e.end),
    });
  }
  return out;
}

const STINTS = buildStints();
const LANES: readonly { id: Lane; label: string }[] = [
  { id: "race", label: "Degree" },
  { id: "club", label: "Club" },
  { id: "stints", label: "Internships" },
];

/* "Now", read on the client only (the server render has no marker). */
function subscribeMinute(fn: () => void) {
  const t = window.setInterval(fn, 60_000);
  return () => window.clearInterval(t);
}
const currentMinute = () => Math.floor(Date.now() / 60_000);
const noMinute = () => null;

function useNowPosition(): number | null {
  const minute = useSyncExternalStore(subscribeMinute, currentMinute, noMinute);
  return minute === null ? null : datePosition(new Date(minute * 60_000));
}

/* ------------------------------------------------------------------ */
/* Chapter                                                             */
/* ------------------------------------------------------------------ */

export function Experience({ full, still }: { full: boolean; still?: string }) {
  const [open, setOpen] = useState<StintId | null>("amazon");
  const baseId = useId();
  const panelId = (id: StintId) => `${baseId}-${id}`;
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
            full && "rounded-xs border border-rule bg-night/90 px-5 py-8 sm:px-8 md:px-10 md:py-10",
          )}
        >
          <p className="label flex items-center gap-3 text-ash">
            <span className="text-signal">{chapter.label}</span>
            <span aria-hidden="true" className="h-px w-8 bg-rule-strong" />
            <span>{chapter.kicker}</span>
          </p>
          <div className="mt-4 flex flex-wrap items-end justify-between gap-x-10 gap-y-4">
            <h2 id={`${baseId}-title`} className="text-headline font-semibold text-paper">
              <SignalText text="Experience" />
            </h2>
            <p className="max-w-[44ch] text-sm leading-relaxed text-mist">
              The degree runs across this chart like a race, and each internship is a stint inside it. Select a bar for the details.
            </p>
          </div>

          {!full && still ? (
            <figure className="relative mt-10 aspect-[21/9] overflow-hidden rounded-xs border border-rule">
              <Image src={still} alt="" fill sizes="(min-width: 1024px) 75vw, 100vw" className="object-cover" />
            </figure>
          ) : null}

          <StintChart open={open} onToggle={(id) => setOpen((cur) => (cur === id ? null : id))} panelId={panelId} />

          <div className="mt-8">
            {STINTS.map((s) => (
              <StintPanel key={s.id} stint={s} id={panelId(s.id)} hidden={open !== s.id} />
            ))}
          </div>

          <LeadershipAwards className="mt-12" />
        </div>
      </Grid>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Chart                                                               */
/* ------------------------------------------------------------------ */

const span = (start: number, end: number): CSSProperties => ({
  left: `${start * 100}%`,
  width: `${Math.max(0, end - start) * 100}%`,
});

function StintChart({
  open,
  onToggle,
  panelId,
}: {
  open: StintId | null;
  onToggle: (id: StintId) => void;
  panelId: (id: StintId) => string;
}) {
  const now = useNowPosition();
  const years = yearCells();

  // Left and right arrows move between the four stint buttons in time order.
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>("button[data-stint]"));
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (i < 0) return;
    e.preventDefault();
    const next = buttons[(i + (e.key === "ArrowRight" ? 1 : buttons.length - 1)) % buttons.length];
    next.focus();
  };

  const ordered = [...STINTS].sort((a, b) => a.start - b.start);

  return (
    <div className="mt-10" onKeyDown={onKeyDown} role="group" aria-label="Stints from 2023 to 2027">
      <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-3 sm:grid-cols-[6.5rem_minmax(0,1fr)] sm:gap-x-5">
        {/* Year axis */}
        <div aria-hidden="true" />
        <div aria-hidden="true" className="relative h-6 border-b border-rule">
          {years.map((y) => (
            <span
              key={y.year}
              className="label absolute top-0 border-l border-rule pl-2 text-ash tabular"
              style={{ left: `${y.start * 100}%` }}
            >
              {y.year}
            </span>
          ))}
        </div>

        {LANES.map((lane) => (
          <Lane key={lane.id} label={lane.label}>
            {/* Year lines */}
            {years.slice(1).map((y) => (
              <span
                key={y.year}
                aria-hidden="true"
                className="absolute inset-y-0 w-px bg-rule/70"
                style={{ left: `${y.start * 100}%` }}
              />
            ))}
            {ordered
              .filter((s) => s.lane === lane.id)
              .map((s) => (
                <StintBar
                  key={s.id}
                  stint={s}
                  now={now}
                  open={open === s.id}
                  controls={panelId(s.id)}
                  onToggle={() => onToggle(s.id)}
                />
              ))}
            {now !== null ? (
              <span
                aria-hidden="true"
                className="absolute inset-y-0 w-px bg-signal/80"
                style={{ left: `${now * 100}%` }}
              />
            ) : null}
          </Lane>
        ))}

        <div aria-hidden="true" />
        <div aria-hidden="true" className="relative h-6">
          {now !== null ? (
            <span className="label absolute top-2 -translate-x-1/2 text-signal" style={{ left: `${now * 100}%` }}>
              Now
            </span>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function Lane({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <div className="label flex h-14 items-center text-mist">{label}</div>
      <div className="relative h-14 border-b border-rule/70">{children}</div>
    </>
  );
}

function StintBar({
  stint,
  now,
  open,
  controls,
  onToggle,
}: {
  stint: Stint;
  now: number | null;
  open: boolean;
  controls: string;
  onToggle: () => void;
}) {
  const label = `${stint.name}, ${stint.period}`;
  if (stint.lane === "race") {
    // The race bar: solid up to now, dashed for the laps still to run, finish flag at the end.
    const solidEnd = now === null ? stint.end : Math.min(stint.end, Math.max(stint.start, now));
    return (
      <button
        type="button"
        data-stint={stint.id}
        aria-expanded={open}
        aria-controls={controls}
        aria-label={label}
        onClick={onToggle}
        className="group absolute inset-y-0 my-auto flex h-9 items-center"
        style={span(stint.start, stint.end)}
      >
        <span
          className={cn(
            "absolute inset-y-0 left-0 my-auto h-2 rounded-xs transition-colors",
            open ? "bg-signal" : "bg-mist/70 group-hover:bg-paper",
          )}
          style={{ width: `${((solidEnd - stint.start) / (stint.end - stint.start)) * 100}%` }}
        />
        <span
          aria-hidden="true"
          className={cn(
            "absolute inset-y-0 right-0 my-auto h-0 border-t-2 border-dashed",
            open ? "border-signal/70" : "border-rule-strong group-hover:border-mist",
          )}
          style={{ left: `${((solidEnd - stint.start) / (stint.end - stint.start)) * 100}%` }}
        />
        <Chequer />
        <span
          className={cn(
            "label absolute -top-0.5 left-0 hidden whitespace-nowrap transition-colors sm:block",
            open ? "text-signal" : "text-mist group-hover:text-paper",
          )}
        >
          {stint.name}
        </span>
      </button>
    );
  }

  if (stint.lane === "club") {
    return (
      <button
        type="button"
        data-stint={stint.id}
        aria-expanded={open}
        aria-controls={controls}
        aria-label={label}
        onClick={onToggle}
        className="group absolute inset-y-0 my-auto h-9"
        style={span(stint.start, stint.end)}
      >
        <span
          aria-hidden="true"
          className={cn(
            "absolute inset-x-0 top-1/2 h-px transition-colors",
            open ? "bg-signal" : "bg-mist/70 group-hover:bg-paper",
          )}
        />
        <span
          aria-hidden="true"
          className={cn("absolute top-1/2 left-0 size-2 -translate-x-1/2 -translate-y-1/2 rotate-45", open ? "bg-signal" : "bg-mist group-hover:bg-paper")}
        />
        <span
          aria-hidden="true"
          className={cn("absolute top-1/2 right-0 size-2 translate-x-1/2 -translate-y-1/2 rotate-45", open ? "bg-signal" : "bg-mist group-hover:bg-paper")}
        />
        <span
          className={cn(
            "label absolute -top-1 left-3 whitespace-nowrap transition-colors",
            open ? "text-signal" : "text-mist group-hover:text-paper",
          )}
        >
          {stint.name}
        </span>
      </button>
    );
  }

  return (
    <button
      type="button"
      data-stint={stint.id}
      aria-expanded={open}
      aria-controls={controls}
      aria-label={label}
      onClick={onToggle}
      className={cn(
        "absolute inset-y-0 my-auto flex h-9 items-center justify-center overflow-hidden rounded-xs border px-1 transition-colors",
        open
          ? "border-signal bg-signal text-night"
          : "border-rule-strong bg-panel-2 text-paper hover:border-mist hover:bg-panel",
      )}
      style={span(stint.start, stint.end)}
    >
      <span className="label hidden truncate sm:inline">{stint.name}</span>
      <span aria-hidden="true" className="label sm:hidden">
        {stint.name.slice(0, 1)}
      </span>
    </button>
  );
}

/** A small chequered flag on a pole at the end of the race bar. */
function Chequer() {
  const cells = [];
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 4; col++) {
      if ((row + col) % 2 === 0) cells.push(<rect key={`${row}-${col}`} x={2 + col * 3} y={row * 3} width="3" height="3" />);
    }
  }
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 14 18"
      width="14"
      height="18"
      className="absolute right-0 bottom-1/2 translate-x-[1px] fill-paper text-mist"
    >
      <rect x="0" y="0" width="1" height="18" className="fill-current" />
      <rect x="2" y="0" width="12" height="9" className="fill-night" />
      {cells}
      <rect x="2" y="0" width="12" height="9" className="fill-none stroke-mist" strokeWidth="0.5" />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Panels                                                              */
/* ------------------------------------------------------------------ */

function StintPanel({ stint, id, hidden }: { stint: Stint; id: string; hidden: boolean }) {
  return (
    <div id={id} hidden={hidden} className="border-t border-rule pt-6">
      {stint.id === "amazon" && amazon ? <JobPanel job={amazon} /> : null}
      {stint.id === "samsung" && samsung ? <JobPanel job={samsung} /> : null}
      {stint.id === "degree" ? <DegreePanel /> : null}
      {stint.id === "dsync" && dsync ? (
        <PanelBody title={`${dsync.role}, ${dsync.org}`} meta={dsync.periodLabel}>
          <p className="max-w-[70ch] text-[0.9375rem] leading-relaxed text-mist">{dsync.note}</p>
        </PanelBody>
      ) : null}
    </div>
  );
}

function PanelBody({ title, meta, children }: { title: string; meta: string; children: ReactNode }) {
  return (
    <div className="grid gap-x-10 gap-y-5 md:grid-cols-12">
      <div className="md:col-span-4">
        <h3 className="text-xl leading-snug font-medium text-paper">{title}</h3>
        <p className="label mt-2.5 text-ash">{meta}</p>
      </div>
      <div className="md:col-span-8">{children}</div>
    </div>
  );
}

function JobPanel({ job }: { job: (typeof experience)[number] }) {
  const project = job.project;
  return (
    <PanelBody title={`${job.role}, ${job.org}`} meta={[job.team, job.periodLabel].filter(Boolean).join(" · ")}>
      <ul className="grid gap-3">
        {job.bullets.map((b) => (
          <li key={b} className="grid grid-cols-[0.75rem_minmax(0,1fr)] gap-2 text-[0.9375rem] leading-relaxed text-mist">
            <span aria-hidden="true" className="mt-[0.7em] h-px w-2 bg-ash" />
            <span>{b}</span>
          </li>
        ))}
      </ul>
      <p className="label mt-5 flex flex-wrap gap-x-3 gap-y-1.5 text-ash">
        {job.tags.map((t) => (
          <span key={t}>{t}</span>
        ))}
      </p>
      {project ? (
        <Link href={`/work/${project}`} className={cn(textLinkClass, "mt-5 inline-flex items-center gap-2 text-sm")}>
          The G2P case study
          <ArrowRight />
        </Link>
      ) : null}
    </PanelBody>
  );
}

function DegreePanel() {
  const e = profile.education;
  return (
    <PanelBody title={e.school} meta={e.periodLabel}>
      <dl className="grid gap-px overflow-hidden rounded-xs border border-rule bg-rule sm:grid-cols-[2fr_1fr]">
        <div className="bg-night p-4">
          <dt className="label text-ash">Degree</dt>
          <dd className="mt-2 text-[0.9375rem] leading-snug text-paper">{e.degree}</dd>
        </div>
        <div className="bg-night p-4">
          <dt className="label text-ash">Graduation</dt>
          <dd className="mt-2 font-mono text-2xl leading-none text-paper tabular">{e.graduation}</dd>
        </div>
      </dl>
    </PanelBody>
  );
}
