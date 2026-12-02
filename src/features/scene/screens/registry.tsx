"use client";

import Image from "next/image";
import type { ComponentType } from "react";
import { SCREEN_SPECS, type ScreenName } from "../anchors";
import { TimingScreen } from "@/features/home/TimingScreen";
import { CommandCenter } from "@/features/halo-sim/ui/CommandCenter";
import { PROJECT_SCREEN_COMPONENTS } from "@/features/projects/screens";

export interface ScreenProps {
  /** False when the screen is mounted but not the focus; pause animation. */
  active: boolean;
}

export interface ScreenEntry {
  /** Rendered at SCREEN_SPECS[name] design pixels. */
  component: ComponentType<ScreenProps>;
  /** Pointer and keyboard reach the content. */
  interactive: boolean;
}

const LABELS: Record<ScreenName, string> = {
  SCREEN_TIMING: "Timing",
  SCREEN_HALO: "HALO",
  SCREEN_MAP: "Map",
  SCREEN_STRATEGY: "Strategy",
  SCREEN_MESSAGE: "Message",
  SCREEN_LAPTOP: "HALO dashboard",
  SCREEN_TV_1: "Feed 1",
  SCREEN_TV_2: "Feed 2",
  SCREEN_TV_3: "Feed 3",
  SCREEN_TV_4: "Feed 4",
  SCREEN_PHONE: "Phone",
};

/**
 * Placeholder until the owning workstream's screen lands: the screen name,
 * its design size and corner marks, so alignment can be checked in the scene.
 */
function placeholder(name: ScreenName): ComponentType<ScreenProps> {
  const { width, height } = SCREEN_SPECS[name];
  const unit = Math.round(Math.min(width, height) / 30);
  function Placeholder({ active }: ScreenProps) {
    return (
      <div
        className="relative h-full w-full bg-[#07090c] font-mono text-mist"
        style={{ padding: unit * 2, fontSize: unit * 0.9 }}
        data-active={active}
      >
        {(["left-0 top-0 border-l border-t", "right-0 top-0 border-r border-t", "left-0 bottom-0 border-l border-b", "right-0 bottom-0 border-r border-b"] as const).map(
          (pos) => (
            <span
              key={pos}
              aria-hidden="true"
              className={`absolute border-ash ${pos}`}
              style={{ width: unit * 2, height: unit * 2, margin: unit }}
            />
          ),
        )}
        <p className="label text-ash" style={{ fontSize: unit * 0.8 }}>
          {name}
        </p>
        <p className="mt-2 tabular text-paper" style={{ fontSize: unit * 1.6 }}>
          {LABELS[name]}
        </p>
        <p className="tabular text-ash" style={{ fontSize: unit * 0.8 }}>
          {width} × {height}
        </p>
      </div>
    );
  }
  Placeholder.displayName = `Placeholder(${name})`;
  return Placeholder;
}


function HaloScreen({ active }: ScreenProps) {
  return <CommandCenter variant="screen" active={active} emitSiteAlerts />;
}

/**
 * The bench laptop has the HALO command dashboard open: a screenshot of the
 * team's app (simulated responders, as the app labels them). A still image
 * paints once, so it costs nothing while the command center next to it runs.
 * The app's theme is light, so the screen is dimmed to sit with the other
 * monitors at night instead of blooming into a white patch in wide shots.
 */
function LaptopScreen() {
  const { width, height } = SCREEN_SPECS.SCREEN_LAPTOP;
  return (
    <div className="relative overflow-hidden bg-[#f4f5f7]" style={{ width, height }}>
      <Image
        src="/images/projects/halo/command-center-live.webp"
        alt=""
        fill
        sizes={`${width}px`}
        className="object-cover object-top"
      />
      <div aria-hidden="true" className="absolute inset-0 bg-[#0b0d10]/45" />
    </div>
  );
}

function TimingMonitor({ active }: ScreenProps) {
  return <TimingScreen active={active} />;
}

/**
 * What renders on each screen. Everything is wired; placeholder() stays for
 * any future screen that does not have content yet.
 */
export const SCREEN_REGISTRY: Record<ScreenName, ScreenEntry> = {
  SCREEN_TIMING: { component: TimingMonitor, interactive: false },
  SCREEN_HALO: { component: HaloScreen, interactive: true },
  SCREEN_MAP: { component: PROJECT_SCREEN_COMPONENTS.SCREEN_MAP, interactive: false },
  SCREEN_STRATEGY: { component: PROJECT_SCREEN_COMPONENTS.SCREEN_STRATEGY, interactive: false },
  SCREEN_MESSAGE: { component: PROJECT_SCREEN_COMPONENTS.SCREEN_MESSAGE, interactive: false },
  SCREEN_LAPTOP: { component: LaptopScreen, interactive: false },
  SCREEN_TV_1: { component: PROJECT_SCREEN_COMPONENTS.SCREEN_TV_1, interactive: false },
  SCREEN_TV_2: { component: PROJECT_SCREEN_COMPONENTS.SCREEN_TV_2, interactive: false },
  SCREEN_TV_3: { component: PROJECT_SCREEN_COMPONENTS.SCREEN_TV_3, interactive: false },
  SCREEN_TV_4: { component: PROJECT_SCREEN_COMPONENTS.SCREEN_TV_4, interactive: false },
  SCREEN_PHONE: { component: PROJECT_SCREEN_COMPONENTS.SCREEN_PHONE, interactive: false },
};

/** Kept for screens added later without content. */
export const placeholderScreen = placeholder;
