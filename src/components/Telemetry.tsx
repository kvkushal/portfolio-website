"use client";

import { useEffect } from "react";
import { onAction } from "@/lib/actions";
import { useSite } from "@/lib/store";
import { startTelemetry, telemetryConfigured, track } from "@/lib/telemetry";

const DEPTHS = [25, 50, 75, 100] as const;

/**
 * Wires site-wide behaviour events to track(): chapters reached and scroll
 * depth on the home rail, page actions (from the radio, palette and tower),
 * the radio opening, Chip's fall, the device tier, and clicks on the resume,
 * email and outbound links. Renders nothing. Does nothing unless PostHog is
 * configured and the visitor has not opted out (see src/lib/telemetry.ts).
 */
export function Telemetry() {
  useEffect(() => {
    if (!telemetryConfigured()) return;

    // Load after the page has settled; Safari has no requestIdleCallback.
    const start = () => void startTelemetry();
    if (typeof window.requestIdleCallback === "function") window.requestIdleCallback(start, { timeout: 4000 });
    else globalThis.setTimeout(start, 2500);

    let lastChapter: string | null = null;
    let deepest = 0;
    const seenAlerts = new Set(useSite.getState().alerts.map((a) => a.id));
    let tierSent = false;
    let radioWasOpen = useSite.getState().radioOpen;
    let paletteWasOpen = useSite.getState().paletteOpen;

    const unsubStore = useSite.subscribe((s) => {
      if (!tierSent && s.tier !== "pending") {
        tierSent = true;
        track("tier", { tier: s.tier, reduced_motion: s.reducedMotion });
      }
      if (s.sceneMode === "home" || window.location.pathname === "/") {
        if (s.chapter !== lastChapter && s.chapter !== "boot") {
          lastChapter = s.chapter;
          track("chapter_view", { chapter: s.chapter, tier: s.tier });
        }
        const pct = Math.round(s.railProgress * 100);
        for (const d of DEPTHS) {
          if (pct >= d && deepest < d) {
            deepest = d;
            track("scroll_depth", { percent: d, chapter: s.chapter });
          }
        }
      }
      if (s.radioOpen && !radioWasOpen) track("radio_open", { chapter: s.chapter });
      radioWasOpen = s.radioOpen;
      for (const a of s.alerts) {
        if (seenAlerts.has(a.id)) continue;
        seenAlerts.add(a.id);
        if (a.title.includes("CHIP")) track("chip_fall", { chapter: s.chapter });
      }
      if (s.paletteOpen && !paletteWasOpen) track("palette_open", {});
      paletteWasOpen = s.paletteOpen;
    });

    const unsubActions = onAction((a) => {
      switch (a.type) {
        case "flyTo":
          track("fly_to", { chapter: a.chapter });
          break;
        case "openProject":
          track("project_open", { slug: a.slug, via: "action" });
          break;
        case "startHaloScenario":
          track("halo_scenario", { scenario: a.scenario });
          break;
        case "openResume":
          track("resume_open", { via: "action" });
          break;
        case "openContact":
          track("contact_click", { via: "action" });
          break;
        case "openRadio":
          break;
      }
    });

    const onClick = (e: MouseEvent) => {
      const link = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!link) return;
      const href = link.getAttribute("href") ?? "";
      const label = (link.textContent ?? "").trim().slice(0, 60);
      if (href.endsWith(".pdf")) track("resume_open", { via: "link", label });
      else if (href.startsWith("mailto:")) track("contact_click", { via: "email" });
      else if (href.startsWith("/work/")) track("project_open", { slug: href.slice(6).split(/[?#]/)[0], via: "link" });
      else if (/^https?:\/\//.test(href) && !href.startsWith(window.location.origin)) {
        track("outbound_click", { host: new URL(href).host, label });
      }
    };
    document.addEventListener("click", onClick, { capture: true });

    return () => {
      unsubStore();
      unsubActions();
      document.removeEventListener("click", onClick, { capture: true });
    };
  }, []);

  return null;
}
