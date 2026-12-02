"use client";

import type { PostHog } from "posthog-js";

/**
 * Behaviour analytics. One entry point, track(), for every custom event on
 * the site. Events go to PostHog when NEXT_PUBLIC_POSTHOG_KEY is set at build
 * time; otherwise track() does nothing. Vercel Web Analytics and Speed
 * Insights (page views, referrers, devices, Core Web Vitals) run separately.
 *
 * Privacy defaults (see /privacy):
 * - nothing loads for visitors who send Do Not Track or Global Privacy
 *   Control, or who opted out on the privacy page;
 * - no cookies: PostHog keeps its ids in sessionStorage, so a visit is one
 *   session and nothing links visits across days;
 * - session replay masks every input, and the chat panel and contact form are
 *   blocked from capture entirely (class ph-no-capture);
 * - event properties never include what a visitor typed.
 */

export type TelemetryEvent =
  | "chapter_view"
  | "scroll_depth"
  | "project_open"
  | "fly_to"
  | "resume_open"
  | "outbound_click"
  | "contact_click"
  | "contact_submit"
  | "radio_open"
  | "radio_question"
  | "halo_scenario"
  | "chip_fall"
  | "palette_open"
  | "palette_command"
  | "lab_tool"
  | "video_play"
  | "projects_filter"
  | "scene_issue"
  | "sound_toggle"
  | "tier";

export type TelemetryProps = Record<string, string | number | boolean | null>;

export const OPT_OUT_KEY = "kv-analytics-optout";

const KEY = process.env.NEXT_PUBLIC_POSTHOG_KEY ?? "";
const HOST = process.env.NEXT_PUBLIC_POSTHOG_HOST ?? "https://us.i.posthog.com";

let client: PostHog | null = null;
let starting = false;
const queue: [TelemetryEvent, TelemetryProps | undefined][] = [];

/** True when this visitor asked not to be tracked, by browser signal or on /privacy. */
export function trackingDeclined(): boolean {
  if (typeof window === "undefined") return true;
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
  if (nav.globalPrivacyControl === true) return true;
  if (nav.doNotTrack === "1") return true;
  try {
    return localStorage.getItem(OPT_OUT_KEY) === "1";
  } catch {
    return false;
  }
}

export function telemetryConfigured(): boolean {
  return KEY.length > 0;
}

/** Load PostHog once, after the page is interactive. Safe to call repeatedly. */
export async function startTelemetry(): Promise<void> {
  if (client || starting || !telemetryConfigured() || trackingDeclined()) return;
  starting = true;
  try {
    const { default: posthog } = await import("posthog-js");
    posthog.init(KEY, {
      api_host: HOST,
      defaults: "2026-08-30",
      persistence: "sessionStorage",
      person_profiles: "identified_only",
      respect_dnt: true,
      capture_pageview: "history_change",
      capture_pageleave: true,
      autocapture: true,
      capture_dead_clicks: true,
      enable_heatmaps: true,
      capture_performance: { web_vitals: true },
      capture_exceptions: true,
      mask_all_element_attributes: false,
      session_recording: {
        maskAllInputs: true,
        blockClass: "ph-no-capture",
      },
    });
    client = posthog;
    for (const [name, props] of queue.splice(0)) client.capture(name, props);
  } catch {
    // Analytics must never break the page.
  } finally {
    starting = false;
  }
}

/** Record a custom event. Never pass anything a visitor typed. */
export function track(name: TelemetryEvent, props?: TelemetryProps): void {
  if (!telemetryConfigured() || trackingDeclined()) return;
  if (client) client.capture(name, props);
  else if (queue.length < 50) queue.push([name, props]);
}

/** Stop all capture for this browser (privacy page opt-out). */
export function optOut(): void {
  try {
    localStorage.setItem(OPT_OUT_KEY, "1");
  } catch {
    // Without storage the opt-out lasts for this page only.
  }
  client?.opt_out_capturing();
  client?.stopSessionRecording();
}

/** Undo optOut(). Takes effect on the next page load. */
export function optIn(): void {
  try {
    localStorage.removeItem(OPT_OUT_KEY);
  } catch {
    // Nothing to undo.
  }
  client?.opt_in_capturing();
}
