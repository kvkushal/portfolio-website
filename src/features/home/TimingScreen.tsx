"use client";

import { chapterById } from "@/content/chapters";
import { profile } from "@/content/profile";
import { projects } from "@/content/projects";
import { IstClock } from "@/components/IstClock";
import { useSite } from "@/lib/store";
import { cn } from "@/lib/utils";

/**
 * Content for SCREEN_TIMING, the ultrawide monitor in the middle of the pit
 * wall, designed at its 2100 × 900 px screen size (SCREEN_SPECS). During the
 * hero it is a timing board: P1 to P8 with their kickers, the row for the
 * chapter the camera is on lit in orange. During the radio chapter it shows
 * how to reach Kushal. The hero's name and timing strip stay in the page
 * overlay above and below it, so the two never repeat each other.
 *
 * Read by the scene's ScreenLayer; `active` is false while the screen is
 * mounted but not the focus, and nothing here animates except the clock.
 */
export function TimingScreen({ active }: { active: boolean }) {
  const chapter = useSite((s) => s.chapter);
  return (
    <div
      className="relative flex h-[900px] w-[2100px] flex-col bg-[#07090c] px-[72px] pt-[56px] pb-[52px] text-paper"
      data-active={active}
    >
      <header className="flex items-center justify-between font-mono text-[30px] tracking-[0.14em] text-mist uppercase">
        <p className="flex items-center gap-[22px]">
          <span className="size-[18px] bg-signal" />
          {chapter === "radio" ? "Team radio" : "Live timing"}
          <span className="text-ash">·</span>
          <span className="text-ash">Pit wall</span>
        </p>
        <p className="flex items-center gap-[18px] tabular">
          <span className="text-ash">Bengaluru</span>
          <IstClock className="text-paper" />
          <span className="text-ash">IST</span>
        </p>
      </header>
      <div className="mt-[34px] h-[2px] bg-rule" />

      {chapter === "radio" ? <RadioBoard /> : <Classification current={chapter} />}

      <footer className="mt-auto flex items-center justify-between border-t-2 border-rule pt-[30px] font-mono text-[28px] tracking-[0.14em] text-mist uppercase">
        <p>
          <span className="text-paper">{profile.name}</span>
          <span className="mx-[18px] text-ash">·</span>
          {chapterById.hero.kicker}
          <span className="mx-[18px] text-ash">·</span>
          {profile.location}
        </p>
        <p className="text-ash">{chapter === "radio" ? chapterById.radio.kicker : `${projects.length} projects`}</p>
      </footer>
    </div>
  );
}

function Classification({ current }: { current: string }) {
  return (
    <ol className="mt-[22px] grid grid-flow-col grid-cols-2 grid-rows-4 gap-x-[56px]">
      {projects.map((p) => {
        const on = p.slug === current;
        return (
          <li
            key={p.slug}
            className={cn(
              "relative grid h-[152px] grid-cols-[110px_minmax(0,1fr)] items-center border-b-2 border-rule pr-[24px]",
              on && "bg-panel-2",
            )}
          >
            <span className={cn("absolute inset-y-0 left-0 w-[8px]", on ? "bg-signal" : "bg-transparent")} />
            <span className={cn("pl-[30px] font-mono text-[34px] tabular", on ? "text-signal" : "text-ash")}>P{p.p}</span>
            <span className="grid min-w-0 gap-[16px]">
              <span className="flex min-w-0 items-baseline justify-between gap-[28px]">
                <span className="truncate text-[50px] leading-none font-medium tracking-[-0.02em]">{p.title}</span>
                <span className="shrink-0 font-mono text-[24px] tracking-[0.12em] text-mist uppercase">{p.kicker}</span>
              </span>
              <span className="truncate font-mono text-[22px] tracking-[0.08em] text-ash">{p.award ?? p.context}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function RadioBoard() {
  const email = profile.links.find((l) => l.kind === "email");
  const github = profile.links.find((l) => l.kind === "github");
  return (
    <div className="flex flex-1 flex-col justify-center gap-[40px]">
      <p className="font-mono text-[30px] tracking-[0.14em] text-ash uppercase">Pit in</p>
      <p className="font-mono text-[112px] leading-none tracking-[-0.01em] text-paper">
        {email ? email.href.replace(/^mailto:/, "") : profile.email}
      </p>
      {github ? (
        <p className="font-mono text-[44px] text-mist">{github.href.replace(/^https?:\/\//, "")}</p>
      ) : null}
    </div>
  );
}
