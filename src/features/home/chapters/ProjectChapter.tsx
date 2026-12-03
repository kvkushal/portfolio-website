"use client";

import dynamic from "next/dynamic";
import Image from "next/image";
import Link from "next/link";
import { ViewTransition, useId, type ReactNode } from "react";
import type { Project } from "@/content/types";
import { WINDOWS as HALO_WINDOWS } from "@/features/halo/timeline";
import { ProjectMiniViz } from "@/features/projects";
import { ArrowRight } from "@/components/icons";
import { buttonClass } from "@/components/ui";
import { dispatch } from "@/lib/actions";
import { chapterElementId } from "@/lib/ActionRouter";
import { Meter } from "@/lib/motion/Meter";
import { SignalText } from "@/lib/motion/SignalText";
import { useInView } from "@/lib/motion/useInView";
import { useSite } from "@/lib/store";
import { cn } from "@/lib/utils";
import { Grid } from "../Grid";
import "../home.css";
import { homeMetrics, type HomeMetric } from "../homeMetrics";
import { BottomScrim } from "../Scrim";

/**
 * Shared-element names and class for the morph into /work/<slug>. They match
 * features/projects/transitions.tsx, which styles the class in projects.css.
 */
const MORPH = "project-morph";

interface ChapterProps {
  project: Project;
  full: boolean;
  /** Section height on the full tier, in vh. */
  heightVh: number;
  still?: string;
}

export function ProjectChapter({ project, full, heightVh, still }: ChapterProps) {
  const titleId = useId();
  const metrics = homeMetrics(project, full ? "full" : "lite");

  return (
    <section
      id={chapterElementId(project.slug)}
      aria-labelledby={titleId}
      className={cn("relative", !full && "border-t border-rule")}
      style={full ? { height: `${heightVh}vh` } : undefined}
    >
      {full ? (
        <FullOverlay project={project} metrics={metrics} titleId={titleId} />
      ) : (
        <LiteLayout project={project} metrics={metrics} titleId={titleId} still={still} />
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Shared pieces                                                       */
/* ------------------------------------------------------------------ */

function LabelRow({ project }: { project: Project }) {
  return (
    <p className="label flex items-center gap-3 text-mist">
      <span className="text-signal tabular">P{project.p}</span>
      <span aria-hidden="true" className="h-px w-8 bg-mist/40" />
      <span>{project.kicker}</span>
    </p>
  );
}

function Title({ project, id, className }: { project: Project; id: string; className?: string }) {
  return (
    <ViewTransition name={`project-${project.slug}-title`} share={MORPH} default="none">
      <h2 id={id} className={cn("text-headline font-semibold text-paper", className)}>
        <SignalText text={project.title} />
      </h2>
    </ViewTransition>
  );
}

function Context({ project }: { project: Project }) {
  return project.award ? (
    <p className="text-[1rem] leading-snug text-balance text-paper">
      <span aria-hidden="true" className="mr-2 inline-block size-1.5 translate-y-[-2px] bg-signal" />
      {project.award}
    </p>
  ) : (
    <p className="text-[1rem] leading-snug text-balance text-mist">{project.context}</p>
  );
}

/** The first sentence of the team note: that it was a team project, and with whom. */
function teamLine(project: Project): string | null {
  const note = project.team?.note;
  if (!note) return null;
  const end = note.search(/\.\s/);
  return end < 0 ? note : note.slice(0, end + 1);
}

function Actions({ project, className }: { project: Project; className?: string }) {
  return (
    <div className={cn("flex flex-wrap items-center gap-3", className)}>
      <Link href={`/work/${project.slug}`} className={buttonClass("primary")}>
        Open the case study
        <ArrowRight className="transition-transform duration-300 ease-out group-hover:translate-x-0.5" />
      </Link>
      {project.slug === "halo" ? (
        <button
          type="button"
          className={buttonClass("secondary")}
          onClick={() => dispatch({ type: "startHaloScenario", scenario: "fall" })}
        >
          Trigger a fall
        </button>
      ) : null}
    </div>
  );
}

function MetricValue({ metric }: { metric: HomeMetric }) {
  return (
    <span className="flex items-baseline gap-1.5">
      <Meter
        value={metric.value}
        from={metric.from}
        duration={metric.from !== undefined ? 1.4 : 0.9}
        className="font-mono text-[1.75rem] leading-none text-paper"
      />
      {metric.unit ? <span className="font-mono text-sm text-mist">{metric.unit}</span> : null}
    </span>
  );
}

/**
 * A chapter's numbers as a short list. Each row reads left to right: the
 * value, then what it measures in plain words, then the detail. The values
 * share one column (subgrid), so the labels line up whatever the digits.
 */
function MetricList({ metrics, className }: { metrics: HomeMetric[]; className?: string }) {
  return (
    <dl className={cn("grid grid-cols-[auto_minmax(0,1fr)] gap-x-5", className)}>
      {metrics.map((m) => (
        <div
          key={m.label}
          className="col-span-2 grid grid-cols-subgrid items-baseline border-t border-rule py-3 first:border-t-0 first:pt-0 last:pb-0"
        >
          <dt className="col-start-2 row-start-1 text-[0.9375rem] leading-snug text-paper">{m.label}</dt>
          <dd className="col-start-1 row-start-1">
            <MetricValue metric={m} />
          </dd>
          {m.context ? (
            <dd className="col-start-2 row-start-2 mt-0.5 text-[0.8125rem] leading-snug text-mist">{m.context}</dd>
          ) : null}
        </div>
      ))}
    </dl>
  );
}

function Viz({ project, className }: { project: Project; className?: string }) {
  return (
    <ViewTransition name={`project-${project.slug}-viz`} share={MORPH} default="none">
      {/* Collapses when the mini visual renders nothing. */}
      <div className={cn("empty:hidden", className)}>
        <ProjectMiniViz slug={project.slug} />
      </div>
    </ViewTransition>
  );
}

/* ------------------------------------------------------------------ */
/* Full tier: a pinned overlay over the scene                          */
/* ------------------------------------------------------------------ */

function FullOverlay({ project, metrics, titleId }: { project: Project; metrics: HomeMetric[]; titleId: string }) {
  const team = teamLine(project);
  // Once HALO's packet has landed the camera holds on the command center,
  // which sits where the mini visual is; the visual steps aside for it.
  const vizAside = useSite(
    (s) => project.slug === "halo" && s.chapter === "halo" && s.chapterProgress >= HALO_WINDOWS.handoff[1] - 0.02,
  );
  return (
    <div className="pointer-events-none sticky top-0 h-svh">
      <BottomScrim />
      <Grid className="relative h-full content-end items-end gap-y-8 pb-[7vh]">
        {/* Lower third: what it is and where to go next. */}
        <div className="pointer-events-auto col-span-full md:col-span-6 xl:col-span-5">
          <LabelRow project={project} />
          <Title project={project} id={titleId} className="mt-4" />
          <p className="mt-5 max-w-[44ch] text-[1.0625rem] leading-[1.6] text-mist">{project.oneLiner}</p>
          <div className="mt-5 grid gap-2">
            {/* On short screens the context line goes first; the case study and the timing screen carry it. */}
            <div className="[@media(max-height:759px)]:hidden">
              <Context project={project} />
            </div>
            {team ? <p className="max-w-[56ch] text-sm leading-relaxed text-mist/80">{team}</p> : null}
          </div>
          <Actions project={project} className="mt-7" />
        </div>

        {/* Telemetry strip, kept clear of the docked radio in the corner. */}
        <aside
          aria-label={`${project.title} in numbers`}
          className="pointer-events-auto col-span-full grid gap-6 md:col-span-6 md:col-start-7 md:mb-[5vh] xl:col-span-5 xl:col-start-7"
        >
          {/* The mini visual is a side detail here; short screens need the room for the scene. */}
          <Viz
            project={project}
            className={cn(
              "ml-auto w-full max-w-[21rem] transition-opacity duration-500 [@media(max-height:819px)]:hidden",
              vizAside && "pointer-events-none opacity-0",
            )}
          />
          <MetricList metrics={metrics} className="rounded-xs border border-rule bg-night/80 px-5 py-4 backdrop-blur-[2px]" />
        </aside>
      </Grid>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Lite tier: stacked, with the 2D visuals                             */
/* ------------------------------------------------------------------ */

function LiteLayout({
  project,
  metrics,
  titleId,
  still,
}: {
  project: Project;
  metrics: HomeMetric[];
  titleId: string;
  still?: string;
}) {
  return (
    <Grid className="content-start gap-y-10 py-20 md:py-28 lg:grid-rows-[auto_1fr] lg:gap-y-12">
      <header className="col-span-full lg:col-span-5">
        <LabelRow project={project} />
        <Title project={project} id={titleId} className="mt-4" />
        <p className="mt-5 max-w-[46ch] text-[1.0625rem] leading-[1.6] text-mist">{project.oneLiner}</p>
        <div className="mt-5">
          <Context project={project} />
        </div>
      </header>

      <div className="col-span-full lg:col-span-7 lg:col-start-6 lg:row-span-2 xl:col-span-6 xl:col-start-7">
        <LiteVisual project={project} still={still} />
      </div>

      <div className="col-span-full lg:col-span-5">
        <MetricList metrics={metrics} className="rounded-xs border border-rule bg-night px-5 py-4" />
        {project.team ? <p className="mt-5 max-w-[56ch] text-sm leading-relaxed text-ash">{project.team.note}</p> : null}
        <Actions project={project} className="mt-7" />
      </div>
    </Grid>
  );
}

// The lite tier's live visuals load on demand: they sit thousands of pixels
// down the page, and G2P's carries Devanagari and Gujarati text, which would
// pull about 230 KB of fonts into the first load.
const CommandCenter = dynamic(() => import("@/features/halo-sim").then((m) => m.CommandCenter), { ssr: false });
const RadioConsole = dynamic(() => import("@/features/g2p").then((m) => m.RadioConsole), { ssr: false });

/**
 * Renders its children once the spot is within about a screen of the
 * viewport, and holds their measured height until then (the classes come
 * from the caller), so nothing jumps when they arrive.
 */
function MountNear({ children, placeholder }: { children: ReactNode; placeholder: string }) {
  const [ref, near] = useInView<HTMLDivElement>({ once: true, rootMargin: "1000px 0px" });
  return (
    <div ref={ref} className={near ? undefined : placeholder}>
      {near ? children : null}
    </div>
  );
}

/** Placeholder heights, measured on phones, tablets and laptops (lite tier). */
const LIVE_PLACEHOLDER: Partial<Record<Project["slug"], string>> = {
  halo: "min-h-[205px] md:min-h-[70px] lg:min-h-[132px]",
  g2p: "min-h-[2500px] md:min-h-[1683px] lg:min-h-[2268px]",
};
const VIZ_PLACEHOLDER = "min-h-[272px] md:min-h-[548px] lg:min-h-[423px]";

/** The chapter's visual on the lite tier: the live 2D component where there is one, else the render and mini viz. */
function LiteVisual({ project, still }: { project: Project; still?: string }) {
  const [ref, inView] = useInView<HTMLDivElement>({ once: false, rootMargin: "120px 0px" });
  let live: ReactNode = null;
  if (project.slug === "halo") live = <CommandCenter variant="compact" active={inView} emitSiteAlerts={inView} />;
  if (project.slug === "g2p") live = <RadioConsole active={inView} />;
  const placeholder = LIVE_PLACEHOLDER[project.slug];

  return (
    // relative + overflow-x-clip: a component inside (G2P's FoldingViz) has a wide
    // visually-hidden table that would otherwise widen the page on phones.
    // content-visibility: the browser skips these until they near the screen,
    // so G2P's Devanagari and Gujarati fonts (about 230 KB) load only then.
    <div ref={ref} className="relative grid gap-4 overflow-x-clip [contain-intrinsic-size:auto_720px] [content-visibility:auto]">
      {still ? (
        <figure className="relative aspect-[16/9] overflow-hidden rounded-xs border border-rule">
          <Image src={still} alt="" fill sizes="(min-width: 1024px) 50vw, 100vw" className="object-cover" />
          <div aria-hidden="true" className={cn("absolute inset-0", "kv-still-shade")} />
        </figure>
      ) : null}
      {live && placeholder ? <MountNear placeholder={placeholder}>{live}</MountNear> : live}
      {project.slug === "g2p" ? (
        <MountNear placeholder={VIZ_PLACEHOLDER}>
          <Viz project={project} />
        </MountNear>
      ) : (
        <Viz project={project} />
      )}
    </div>
  );
}
