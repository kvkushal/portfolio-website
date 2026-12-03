"use client";

import Image, { getImageProps } from "next/image";
import type { CSSProperties, MouseEvent } from "react";
import { chapterById } from "@/content/chapters";
import { profile } from "@/content/profile";
import { buttonClass } from "@/components/ui";
import { dispatch } from "@/lib/actions";
import { chapterElementId } from "@/lib/ActionRouter";
import { Meter } from "@/lib/motion/Meter";
import { SignalText } from "@/lib/motion/SignalText";
import { cn } from "@/lib/utils";
import { isBootRunning, useBootDecision } from "../BootSequence";
import { Grid } from "../Grid";
import "../home.css";
import { BottomScrim, TopScrim } from "../Scrim";

const delay = (ms: number) => ({ "--d": `${ms}ms` }) as CSSProperties;

/**
 * The name, locked in from signal noise, over a pulse trace that resolves from
 * noise into clean beats (the shape HALO's band-pass filter produces), then a
 * timing strip of three real numbers. On the full tier the name sits at the top
 * of the frame and the strip at the bottom, so the timing screen in the middle
 * of the hero shot stays clear; on the lite tier it is one stacked column.
 */
export function Hero({ full, still }: { full: boolean; still?: string }) {
  return (
    <section
      id={chapterElementId("hero")}
      aria-labelledby="hero-name"
      className="relative"
      style={full ? { height: "150vh" } : undefined}
    >
      {full ? <FullHero /> : <LiteHero still={still} />}
    </section>
  );
}

function FullHero() {
  return (
    <div className="pointer-events-none sticky top-0 h-svh">
      <TopScrim strength={0.92} />
      <BottomScrim strength={0.95} />
      <Grid className="relative h-full grid-rows-[auto_minmax(0,1fr)_auto] pt-[8vh] pb-[5vh]">
        <div className="pointer-events-auto col-span-full grid gap-x-6 gap-y-8 xl:grid-cols-12">
          <div className="xl:col-span-8">
            <NameBlock animate />
          </div>
          <Intro className="max-w-[46ch] xl:col-span-4 xl:self-end xl:pb-[1.2rem]" />
        </div>
        {/* Bottom band: the timing strip, clear of the timing screen and of Chip's corner. */}
        <div className="pointer-events-auto col-span-full row-start-3 flex flex-wrap items-end justify-between gap-x-16 gap-y-6 xl:pr-16">
          <TimingStrip
            context="tall"
            className="min-w-0 flex-1 xl:max-w-[62rem]"
          />
          {/* Below 1280 px the docked radio's hint would land on it; the tower shows what is next anyway. */}
          <Cue className="hidden pb-1 xl:inline-flex" />
        </div>
      </Grid>
    </div>
  );
}

/**
 * Lite tier (phones, reduced motion, browsers without WebGL). Below 1024 px
 * the copy is one stacked column and the hero render follows it as a figure,
 * so the name and intro are the first thing to paint. From 1024 px the render
 * fills the frame and the copy takes the full tier's layout, so a laptop
 * without WebGL still sees the garage with the timing screen clear.
 */
function LiteHero({ still }: { still?: string }) {
  return (
    <>
      <div className="kv-hero-lite relative isolate flex min-h-svh flex-col justify-end overflow-hidden lg:h-svh lg:min-h-[44rem]">
        {still ? <LiteBackdrop src={still} /> : null}
        <Grid className="pt-28 pb-12 md:pb-16 lg:h-full lg:grid-rows-[auto_minmax(0,1fr)_auto] lg:pt-[8vh] lg:pb-[5vh]">
          <div className="col-span-full grid gap-x-6 lg:grid-cols-12 lg:gap-y-8">
            <div className="lg:col-span-8">
              <NameBlock />
            </div>
            <Intro className="mt-10 md:mt-12 lg:col-span-4 lg:mt-0 lg:max-w-[46ch] lg:self-end lg:pb-[1.2rem]" />
          </div>
          <div className="col-span-full mt-12 flex flex-wrap items-end justify-between gap-x-16 gap-y-10 md:mt-16 lg:row-start-3 lg:mt-0 xl:pr-16">
            <TimingStrip
              context="tall-lg"
              className="w-full border-t border-rule pt-8 lg:w-auto lg:min-w-0 lg:flex-1 lg:border-t-0 lg:pt-0 xl:max-w-[62rem]"
            />
            <Cue className="inline-flex lg:hidden xl:inline-flex xl:pb-1" />
          </div>
        </Grid>
      </div>
      {still ? <LiteStill src={still} /> : null}
    </>
  );
}

const STILL_ALT =
  "The garage at night, seen from behind the pit wall: the live timing screen and project monitors on the desk, the tool wall behind.";

/** A transparent pixel: what phones load for the backdrop, which they never show. */
const BLANK =
  "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

/**
 * From 1024 px: the Blender render of the hero shot fills the frame behind the
 * copy. The <picture> source only matches wide screens, so phones never
 * download it; they get the figure under the copy instead (LiteStill).
 */
function LiteBackdrop({ src }: { src: string }) {
  const {
    props: { srcSet: wide },
  } = getImageProps({
    src,
    alt: STILL_ALT,
    width: 1920,
    height: 1080,
    sizes: "100vw",
  });
  return (
    <div className="absolute inset-0 -z-10 hidden lg:block">
      <picture>
        <source media="(min-width: 64rem)" srcSet={wide} sizes="100vw" />
        <img
          src={BLANK}
          alt={STILL_ALT}
          decoding="async"
          fetchPriority="high"
          className="absolute inset-0 h-full w-full object-cover object-[58%_50%]"
        />
      </picture>
      <div aria-hidden="true" className="kv-backdrop-shade absolute inset-0" />
    </div>
  );
}

/** Below 1024 px: the render as a figure after the hero copy. */
function LiteStill({ src }: { src: string }) {
  return (
    <Grid className="pb-16 lg:hidden">
      <figure className="relative col-span-full aspect-[16/9] overflow-hidden rounded-xs border border-rule">
        <Image
          src={src}
          alt={STILL_ALT}
          fill
          sizes="100vw"
          className="object-cover"
        />
        <div aria-hidden="true" className="kv-still-shade absolute inset-0" />
      </figure>
    </Grid>
  );
}

/* ------------------------------------------------------------------ */

/**
 * animate: lock the name in from signal noise (full tier, after the boot). The
 * lite tier renders it as plain text, so phones paint it with the first frame.
 */
function NameBlock({ animate = false }: { animate?: boolean }) {
  const decision = useBootDecision();
  return (
    <>
      <h1
        id="hero-name"
        className="font-serif text-[clamp(4rem,11vw,10.5rem)] leading-[0.88] font-normal text-paper italic"
        style={{ letterSpacing: "-0.02em" }}
      >
        {animate ? (
          <SignalText
            text={profile.name}
            duration={0.9}
            holdIf={isBootRunning}
            play={decision === "done"}
          />
        ) : (
          profile.name
        )}
      </h1>
      {/* What a recruiter reads first after the name: the role, then where. */}
      <p
        className={cn(
          "kv-reveal",
          "mt-4 text-[clamp(1.25rem,1.9vw,1.75rem)] leading-tight font-medium tracking-[-0.01em] text-paper md:mt-5",
        )}
        style={delay(120)}
      >
        {profile.role}
      </p>
      <p
        className={cn(
          "kv-reveal",
          "mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[clamp(0.9375rem,1.15vw,1.0625rem)] text-mist",
        )}
        style={delay(200)}
      >
        <span aria-hidden="true" className="inline-block size-[7px] bg-signal" />
        <span>{profile.credentials}</span>
        <span aria-hidden="true" className="text-ash">
          ·
        </span>
        <span>{profile.location}</span>
      </p>
      <PulseTrace
        className={cn("kv-reveal", animate ? "mt-5" : "mt-6 md:mt-8")}
        play={decision === "done"}
        slim={animate}
      />
    </>
  );
}

/** The intro sentence, then the two things a recruiter wants next: the resume and a way to write. */
function Intro({ className }: { className?: string }) {
  return (
    <div className={cn("kv-reveal", "max-w-[50ch]", className)} style={delay(360)}>
      <p className="text-[1.0625rem] leading-[1.6] text-paper/90">{profile.intro}</p>
      <div className="mt-6 flex flex-wrap items-center gap-3">
        <a href={profile.resumeHref} target="_blank" rel="noopener noreferrer" className={buttonClass("primary")}>
          Resume
          <span className="visually-hidden"> (PDF, opens in a new tab)</span>
        </a>
        <a href={`mailto:${profile.email}`} className={buttonClass("secondary")}>
          Email me
        </a>
      </div>
    </div>
  );
}

/**
 * Three real numbers from the resume. Each reads value first, then what it
 * measures in plain words, then the detail. Over the scene the strip must
 * stay clear of the timing screen, so on screens under 860 px tall the detail
 * line is kept for screen readers only ("tall", or "tall-lg" from 1024 px up).
 */
function TimingStrip({
  className,
  context = "shown",
}: {
  className?: string;
  context?: "shown" | "tall" | "tall-lg";
}) {
  const decision = useBootDecision();
  return (
    <dl
      className={cn("kv-reveal", "grid gap-y-6 sm:grid-cols-3", className)}
      style={delay(480)}
    >
      {profile.heroStats.map((s, i) => (
        <div
          key={s.label}
          className={cn(
            "flex min-w-0 flex-col sm:pr-6",
            i > 0 && "sm:border-l sm:border-rule sm:pl-6",
          )}
        >
          {/* The label comes first for screen readers; the value shows first. */}
          <dt className="order-2 mt-2.5 text-[0.9375rem] leading-snug text-paper/90">
            {s.label}
          </dt>
          <dd className="order-1 flex flex-wrap items-baseline gap-x-2">
            <Meter
              value={s.value}
              play={decision === "done"}
              delay={0.25 + i * 0.12}
              className="text-[clamp(1.75rem,2.6vw,2.5rem)] leading-none font-medium tracking-[-0.02em] text-paper tabular"
            />
            {s.unit ? <span className="label text-mist">{s.unit}</span> : null}
          </dd>
          {s.context ? (
            <dd
              className={cn(
                "order-3 mt-1 text-sm leading-snug text-mist",
                context === "tall" && "[@media(max-height:859px)]:sr-only",
                context === "tall-lg" &&
                  "lg:[@media(max-height:859px)]:sr-only",
              )}
            >
              {s.context}
            </dd>
          ) : null}
        </div>
      ))}
    </dl>
  );
}

/* ------------------------------------------------------------------ */
/* Pulse trace                                                         */

const TRACE_W = 960;
const TRACE_H = 64;
const TRACE_SAMPLES = 480;
const TRACE_BEATS = 8;

/** Deterministic noise in [-0.5, 0.5]. */
function hash(i: number): number {
  const s = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s) - 0.5;
}

/**
 * A pulse waveform (systolic peak, dicrotic notch, diastolic wave) that starts
 * buried in noise on the left and comes out clean on the right, the way a
 * band-pass filter settles. Built once at module load, so SSR and client match.
 */
const TRACE_PATH = (() => {
  const parts: string[] = [];
  for (let i = 0; i <= TRACE_SAMPLES; i++) {
    const u = i / TRACE_SAMPLES;
    const phase = (u * TRACE_BEATS) % 1;
    const g = (mu: number, sigma: number, a: number) =>
      a * Math.exp(-((phase - mu) ** 2) / (2 * sigma * sigma));
    const pulse = g(0.2, 0.05, 1) + g(0.43, 0.075, 0.36) - g(0.33, 0.018, 0.1);
    const noiseAmp = 0.55 * Math.max(0, 1 - u * 1.9) ** 2;
    const value =
      pulse * Math.min(1, 0.25 + u * 1.5) +
      noiseAmp * (hash(i) + 0.6 * hash(i * 3.7));
    const x = u * TRACE_W;
    const y =
      TRACE_H - 6 - Math.max(-0.15, Math.min(1.1, value)) * (TRACE_H - 14);
    parts.push(`${i === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`);
  }
  return parts.join(" ");
})();

function PulseTrace({
  className,
  play,
  slim = false,
}: {
  className?: string;
  play: boolean;
  /** Over the 3D scene: a thinner trace and no caption, so the timing screen below stays clear. */
  slim?: boolean;
}) {
  return (
    <figure
      className={cn("relative max-w-[60rem]", className)}
      style={delay(200)}
    >
      <svg
        viewBox={`0 0 ${TRACE_W} ${TRACE_H}`}
        preserveAspectRatio="none"
        className={cn(
          "kv-pulse block w-full overflow-visible",
          slim ? "h-[clamp(1.75rem,3vw,2.5rem)]" : "h-[clamp(2.75rem,5vw,4rem)]",
        )}
        data-play={play}
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="kv-pulse-fade" x1="0" x2="1" y1="0" y2="0">
            <stop offset="0" stopColor="var(--color-ash)" stopOpacity="0.35" />
            <stop
              offset="0.55"
              stopColor="var(--color-paper)"
              stopOpacity="0.8"
            />
            <stop offset="1" stopColor="var(--color-signal)" stopOpacity="1" />
          </linearGradient>
        </defs>
        <line
          x1="0"
          x2={TRACE_W}
          y1={TRACE_H - 6}
          y2={TRACE_H - 6}
          stroke="var(--color-rule)"
          strokeWidth="1"
        />
        <path
          d={TRACE_PATH}
          pathLength={1}
          fill="none"
          stroke="url(#kv-pulse-fade)"
          strokeWidth="1.6"
          strokeLinejoin="round"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
          className="kv-pulse-line"
        />
      </svg>
      {slim ? null : (
        <figcaption className="label mt-2 flex flex-wrap justify-between gap-x-4 gap-y-1 text-mist">
          <span className="whitespace-nowrap">Raw pulse</span>
          <span className="whitespace-nowrap">
            Band-pass 0.5 to 4 Hz · clean beats
          </span>
        </figcaption>
      )}
    </figure>
  );
}

/* ------------------------------------------------------------------ */

function Cue({ className }: { className?: string }) {
  const next = chapterById.about;
  const goNext = (e: MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    dispatch({ type: "flyTo", chapter: next.id });
  };
  return (
    <a
      href={`#${chapterElementId(next.id)}`}
      onClick={goNext}
      className={cn(
        "kv-reveal",
        // Display comes from the caller (inline-flex, or hidden on some widths).
        "w-fit items-center gap-4 text-mist transition-colors hover:text-paper",
        className,
      )}
      style={delay(560)}
    >
      <span className="kv-cue" aria-hidden="true" />
      <span className="label">
        Scroll <span aria-hidden="true">·</span> next{" "}
        {next.p ? <span className="text-signal">P{next.p}</span> : null}{" "}
        {next.label}
      </span>
    </a>
  );
}
