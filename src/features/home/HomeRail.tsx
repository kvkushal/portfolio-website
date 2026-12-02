"use client";

import { useEffect, useRef, type CSSProperties } from "react";
import { chapters } from "@/content/chapters";
import { isProjectSlug, projectBySlug } from "@/content/projects";
import type { ChapterId } from "@/content/types";
import { chapterElementId, scrollToChapter } from "@/lib/ActionRouter";
import { ScrollTrigger } from "@/lib/motion/gsap";
import { getLenis } from "@/lib/motion/SmoothScroll";
import { useSite } from "@/lib/store";
import { About } from "./chapters/About";
import { Experience } from "./chapters/Experience";
import { Hero } from "./chapters/Hero";
import { ProjectChapter } from "./chapters/ProjectChapter";
import { ProjectsIntro } from "./chapters/ProjectsIntro";
import { Radio } from "./chapters/Radio";
import { FULL_SECTION_VH, TOWER_WIDTH, type SceneStills } from "./layout";
import { readRail, type RailSpan } from "./rail";
import { setHomeRailActive } from "./railStore";

// A hard load of /#chapter-x is handled once per document.
let hashHandled = false;

/**
 * The home's chapters and the scroll wiring behind the camera rail.
 *
 * - While the page is visible it sets sceneMode "home" (and "off" again when
 *   React Activity hides it, unless another page has taken the scene).
 * - One ScrollTrigger over the whole page writes chapter, chapterProgress and
 *   railProgress to the store (see rail.ts for what they mean). Until the boot
 *   finishes the store says chapter "boot" at progress 0.5, which holds the
 *   camera on the boot shot.
 * - On the full tier, sections get the heights in layout.ts and their overlays
 *   are sticky; on the lite tier everything is content height.
 */
export function HomeRail({ stills }: { stills: SceneStills }) {
  const tier = useSite((s) => s.tier);
  const full = tier === "full";
  const mainRef = useRef<HTMLElement>(null);

  useEffect(() => {
    useSite.getState().setSceneMode("home");
    setHomeRailActive(true);
    return () => {
      setHomeRailActive(false);
      const site = useSite.getState();
      if (site.sceneMode === "home") site.setSceneMode("off");
    };
  }, []);

  useEffect(() => {
    if (tier === "pending") return;
    const main = mainRef.current;
    if (!main) return;

    let spans: RailSpan[] = [];
    let railEnd = 0;

    const measure = () => {
      const y = window.scrollY;
      spans = chapters.map((c) => {
        const el = document.getElementById(chapterElementId(c.id));
        if (!el) return { id: c.id, top: 0, height: 0 };
        const box = el.getBoundingClientRect();
        return { id: c.id, top: box.top + y, height: box.height };
      });
      railEnd = Math.max(0, main.getBoundingClientRect().bottom + y - window.innerHeight);
    };

    const write = () => {
      const site = useSite.getState();
      if (!site.bootDone) {
        if (site.chapter !== "boot") site.setChapter("boot");
        if (site.chapterProgress !== 0.5 || site.railProgress !== 0) site.setRail(0, 0.5);
        return;
      }
      const reading = readRail(spans, window.scrollY, window.innerHeight, railEnd);
      if (!reading) return;
      if (site.chapter !== reading.chapter) site.setChapter(reading.chapter);
      if (site.chapterProgress !== reading.chapterProgress || site.railProgress !== reading.railProgress) {
        site.setRail(reading.railProgress, reading.chapterProgress);
      }
    };

    measure();
    write();

    const trigger = ScrollTrigger.create({
      start: 0,
      end: "max",
      onUpdate: write,
      onRefresh: () => {
        measure();
        write();
      },
    });

    // Layout changes that are not window resizes: the tier switch, web fonts,
    // the stint panels opening.
    let frame = 0;
    const resize = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => ScrollTrigger.refresh());
    });
    resize.observe(main);

    const offBoot = useSite.subscribe((s, prev) => {
      if (s.bootDone !== prev.bootDone) write();
    });

    if (!hashHandled) {
      hashHandled = true;
      const target = window.location.hash.startsWith("#chapter-") ? window.location.hash.slice("#chapter-".length) : "";
      const chapter = chapters.find((c) => c.id === target);
      if (chapter) requestAnimationFrame(() => scrollToChapter(chapter.id, getLenis(), true));
    }

    return () => {
      trigger.kill();
      resize.disconnect();
      cancelAnimationFrame(frame);
      offBoot();
    };
  }, [tier]);

  return (
    <main
      id="home"
      ref={mainRef}
      data-tier={tier}
      // The boot inline script may add data-boot="run" before hydration.
      suppressHydrationWarning
      className="relative"
      style={{ "--tower-w": TOWER_WIDTH } as CSSProperties}
    >
      {chapters.map((c) => (
        <Chapter key={c.id} id={c.id} full={full} stills={stills} />
      ))}
    </main>
  );
}

function Chapter({ id, full, stills }: { id: ChapterId; full: boolean; stills: SceneStills }) {
  if (id === "boot") {
    return (
      // The boot overlay itself renders from the root providers (above every
      // layer); this empty section is the "boot" anchor for the rail.
      <section id={chapterElementId("boot")} aria-hidden="true" className="relative h-0" />
    );
  }
  if (id === "hero") return <Hero full={full} still={stills.hero} />;
  if (id === "about") return <About full={full} still={stills.about} />;
  if (id === "experience") return <Experience full={full} still={stills.experience} />;
  if (id === "projects") return <ProjectsIntro full={full} still={stills.projects} />;
  if (id === "radio") return <Radio full={full} />;
  if (!isProjectSlug(id)) return null;
  return (
    <ProjectChapter project={projectBySlug[id]} full={full} heightVh={FULL_SECTION_VH[id] ?? 220} still={stills[id]} />
  );
}
