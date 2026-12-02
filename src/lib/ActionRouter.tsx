"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import type { ChapterId } from "@/content/types";
import { profile } from "@/content/profile";
import { REFERENCE_LINE } from "@/features/home/rail";
import { onAction } from "./actions";
import { useLenis } from "./motion/SmoothScroll";
import { useSite } from "./store";

export function chapterElementId(chapter: ChapterId): string {
  return `chapter-${chapter}`;
}

/**
 * Scroll the home page to a chapter section, or with `progress` (0 to 1) to a
 * point inside it, in the rail's chapterProgress units. Returns false if the
 * chapter is not on the page.
 */
export function scrollToChapter(
  chapter: ChapterId,
  lenis: ReturnType<typeof useLenis>,
  immediate = false,
  progress?: number,
): boolean {
  const el = document.getElementById(chapterElementId(chapter));
  if (!el) return false;
  if (progress !== undefined) {
    // The inverse of readRail (src/features/home/rail.ts), which measures
    // progress at the viewport's reference line.
    const top = el.getBoundingClientRect().top + window.scrollY;
    const y = Math.max(0, top + progress * el.offsetHeight - window.innerHeight * REFERENCE_LINE);
    if (lenis) lenis.scrollTo(y, { duration: immediate ? 0 : 1.8, immediate, easing: (t) => 1 - Math.pow(1 - t, 4) });
    else window.scrollTo({ top: y, behavior: immediate ? "auto" : "smooth" });
    return true;
  }
  if (lenis) {
    lenis.scrollTo(el, { duration: immediate ? 0 : 1.8, immediate, easing: (t) => 1 - Math.pow(1 - t, 4) });
  } else {
    el.scrollIntoView({ behavior: immediate ? "auto" : "smooth", block: "start" });
  }
  return true;
}

/**
 * Handles page actions from the radio, command palette, timing tower and
 * keyboard. Feature-specific actions (e.g. startHaloScenario) are also
 * handled by the feature that owns them; this router only moves the page.
 */
export function ActionRouter() {
  const router = useRouter();
  const pathname = usePathname();
  const lenis = useLenis();
  const pendingChapter = useRef<ChapterId | null>(null);

  // After navigating home for a flyTo, finish the scroll once the page exists.
  useEffect(() => {
    if (pathname !== "/" || !pendingChapter.current) return;
    const chapter = pendingChapter.current;
    pendingChapter.current = null;
    requestAnimationFrame(() => scrollToChapter(chapter, lenis));
  }, [pathname, lenis]);

  useEffect(() => {
    return onAction((action) => {
      const flyTo = (chapter: ChapterId) => {
        if (pathname === "/" && scrollToChapter(chapter, lenis)) return;
        pendingChapter.current = chapter;
        router.push(`/#${chapterElementId(chapter)}`);
      };

      switch (action.type) {
        case "flyTo":
          flyTo(action.chapter);
          break;
        case "openProject":
          router.push(`/work/${action.slug}`);
          break;
        case "startHaloScenario":
          // On the 3D tier, land on the command center hold so the scenario
          // plays where it can be seen. The rail module carries three.js, so
          // it is loaded here only when needed (the scene has it loaded).
          if (pathname === "/" && useSite.getState().tier === "full") {
            void import("@/features/scene/rail/path").then(({ HALO_COMMAND_HOLD: [start, end] }) => {
              if (!scrollToChapter("halo", lenis, false, (start + end) / 2)) flyTo("halo");
            });
          } else {
            flyTo("halo");
          }
          // halo-sim subscribes when its module loads; load it now so a
          // scenario dispatched from another page still runs. Each action
          // object runs once, so this is safe if it already handled it.
          void import("@/features/halo-sim/store").then((m) => m.handlePageAction(action));
          break;
        case "openResume":
          openResumeTab();
          break;
        case "openContact":
          flyTo("radio");
          break;
        case "openRadio":
          useSite.getState().setRadioOpen(true);
          break;
      }
    });
  }, [router, pathname, lenis]);

  return null;
}

/**
 * Open the resume in a new tab. With the "noopener" feature window.open
 * returns null even when the tab opens, so null could not tell a blocked
 * popup apart; open plainly and cut the opener link by hand instead. A
 * stream event is not a user gesture, so Safari may block the popup; then
 * the PDF opens in this tab.
 */
function openResumeTab() {
  const tab = window.open(profile.resumeHref, "_blank");
  if (tab) tab.opener = null;
  else window.location.assign(profile.resumeHref);
}
