"use client";

import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { AlertToasts } from "@/components/AlertToasts";
import { CommandPalette } from "@/components/CommandPalette";
import { SilentBoundary } from "@/components/SilentBoundary";
import { TabTitle } from "@/components/TabTitle";
import { Telemetry } from "@/components/Telemetry";
import { TimingTower } from "@/components/TimingTower";
import { BootSequence } from "@/features/home/BootSequence";
import { ActionRouter } from "@/lib/ActionRouter";
import { detectTierDetail, prefersReducedMotion } from "@/lib/capability";
import { SmoothScroll } from "@/lib/motion/SmoothScroll";
import { SoundDirector } from "@/lib/sound/SoundDirector";
import { type SceneIssue, useSite } from "@/lib/store";
import { track, trackingDeclined } from "@/lib/telemetry";

// Client-only islands. The scene (three.js, about 1.7 MB) loads only on the
// full tier, and only once a page asks for it, so a visitor who lands on a
// project page does not download it.
const SceneHost = dynamic(() => import("@/features/scene").then((m) => m.SceneHost), { ssr: false });
const ChipDock = dynamic(() => import("@/features/chip").then((m) => m.ChipDock), { ssr: false });
const RadioPanel = dynamic(() => import("@/features/radio").then((m) => m.RadioPanel), { ssr: false });

/**
 * Drop to the lite tier for the rest of the visit and record why, so the
 * timing tower can say the 3D view is off instead of leaving a blank frame.
 */
function sceneFailed(issue: SceneIssue) {
  const { setSceneIssue, setTier } = useSite.getState();
  setSceneIssue(issue);
  setTier("lite");
  track("scene_issue", { issue });
}

function TierDetector() {
  const setTier = useSite((s) => s.setTier);
  const setReducedMotion = useSite((s) => s.setReducedMotion);

  useEffect(() => {
    setReducedMotion(prefersReducedMotion());
    const first = detectTierDetail();
    setTier(first.tier);
    if (first.issue) {
      useSite.getState().setSceneIssue(first.issue);
      track("scene_issue", { issue: first.issue });
    }
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => setReducedMotion(mq.matches);
    mq.addEventListener("change", onChange);

    // A window opened narrow and then widened should get the 3D without a
    // reload. Only upgrade: shrinking a full-tier window keeps the scene. A
    // scene that crashed or lost its context stays off until a reload.
    let timer = 0;
    const onResize = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const s = useSite.getState();
        if (s.tier !== "lite" || s.sceneIssue === "scene-error" || s.sceneIssue === "context-lost") return;
        const next = detectTierDetail();
        if (next.tier === "full") {
          s.setSceneIssue(null);
          setTier("full");
        }
      }, 300);
    };
    window.addEventListener("resize", onResize);

    // The scene is the only WebGL canvas on the site. three.js asks the
    // browser to restore a lost context; if that has not happened within 3 s
    // (GPU process crash, too many contexts), show the lite tier instead of a
    // frozen or black frame. The detection probe's canvas is never attached,
    // so its deliberate loseContext() does not reach this listener.
    let lostTimer = 0;
    const onLost = () => {
      if (useSite.getState().tier !== "full") return;
      window.clearTimeout(lostTimer);
      lostTimer = window.setTimeout(() => sceneFailed("context-lost"), 3000);
    };
    const onRestored = () => window.clearTimeout(lostTimer);
    window.addEventListener("webglcontextlost", onLost, true);
    window.addEventListener("webglcontextrestored", onRestored, true);

    return () => {
      mq.removeEventListener("change", onChange);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("webglcontextlost", onLost, true);
      window.removeEventListener("webglcontextrestored", onRestored, true);
      window.clearTimeout(timer);
      window.clearTimeout(lostTimer);
    };
  }, [setTier, setReducedMotion]);

  return null;
}

export function Providers({ children, analytics }: { children: ReactNode; analytics: boolean }) {
  const tier = useSite((s) => s.tier);
  const sceneRequested = useSite((s) => s.sceneRequested);
  const pathname = usePathname();

  return (
    <SmoothScroll>
      <TierDetector />
      <ActionRouter />
      <TabTitle />
      <Telemetry />
      <SoundDirector />
      {tier === "full" && sceneRequested ? (
        // If WebGL or a 3D asset fails, drop to the lite tier instead of a blank page.
        <SilentBoundary onError={() => sceneFailed("scene-error")}>
          <SceneHost />
        </SilentBoundary>
      ) : null}
      <TimingTower />
      <div className="relative" style={{ zIndex: "var(--z-content)" }}>
        {children}
      </div>
      {/* After the content so its inline script finds main#home; outside the
          content layer so it covers the tower, Chip and the radio. */}
      {pathname === "/" ? <BootSequence /> : null}
      <SilentBoundary>
        <ChipDock />
      </SilentBoundary>
      <SilentBoundary>
        <RadioPanel />
      </SilentBoundary>
      <AlertToasts />
      <CommandPalette />
      {analytics ? (
        <>
          {/* Visitors who send Do Not Track or Global Privacy Control, or who
              opted out on /privacy, send nothing to Vercel either. */}
          <Analytics beforeSend={(event) => (trackingDeclined() ? null : event)} />
          <SpeedInsights beforeSend={(event) => (trackingDeclined() ? null : event)} />
        </>
      ) : null}
    </SmoothScroll>
  );
}
