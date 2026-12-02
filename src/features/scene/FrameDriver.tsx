"use client";

import { useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import type { WebGLRenderer } from "three";
import { frameTime } from "@/lib/motion/frameClock";
import { gsap } from "@/lib/motion/gsap";
import { useSite } from "@/lib/store";
import { cameraState } from "./CameraRig";
import { garageRoot } from "./Garage";
import { GpuTimer } from "./gpuTimer";
import { PacingGovernor, dueForRender, type Quality } from "./quality";

/** Longest step of the scene clock, in seconds: after a pause the scene resumes instead of jumping. */
const MAX_STEP = 0.1;
/** A tier change recompiles shaders, so it waits until the camera has been still this long (ms)... */
const STILL_MS = 400;
/** ...or until it has waited this long. */
const PENDING_MAX_MS = 6000;
/** Time the GPU on every n-th rendered frame. */
const GPU_SAMPLE_EVERY = 4;

export interface FrameDriverProps {
  /** The scene is on and the tab is visible. */
  active: boolean;
  tier: Quality;
  /** False when the tier is pinned with ?quality= (no pacing decisions). */
  pacing: boolean;
  onTier: (tier: Quality) => void;
}

interface Settings {
  tier: Quality;
  pacing: boolean;
  onTier: (tier: Quality) => void;
}

/**
 * The loop itself, outside React. One per canvas; it keeps the pacing
 * governor and the scene clock across pauses (tab hidden, scene off).
 * The canvas carries data-quality, data-rate and data-gpu (median GPU ms
 * per frame lately) for QA scripts.
 */
class SceneLoop {
  private governor: PacingGovernor | null = null;
  private clock = 0;
  private settings: Settings = { tier: "high", pacing: true, onTier: () => undefined };

  configure(settings: Settings, canvas: HTMLCanvasElement): void {
    this.settings = settings;
    canvas.dataset.quality = settings.tier;
  }

  /** Start ticking; returns the stop function. */
  start(renderer: WebGLRenderer, advance: (timestamp: number) => void): () => void {
    const canvas = renderer.domElement;
    const g = (this.governor ??= new PacingGovernor({ tier: this.settings.tier, halfRate: false }));
    const gpu = new GpuTimer(renderer.getContext() as WebGL2RenderingContext);
    const gpuWindow: number[] = [];
    let ready = false;
    let last = -1;
    let lastRender = -1;
    let halfRate = g.current.halfRate;
    let pending: Quality | null = null;
    let pendingAt = 0;
    let stillAt = -1;
    let rendered = 0;
    canvas.dataset.rate = halfRate ? "half" : "full";

    const tick = () => {
      const now = frameTime();
      const interval = last < 0 ? 0 : now - last;
      last = now;
      const { pacing, tier, onTier } = this.settings;

      gpu.poll((ms) => {
        if (ready && !pending) g.observeGpu(ms);
        gpuWindow.push(ms);
        if (gpuWindow.length >= 15) {
          canvas.dataset.gpu = [...gpuWindow].sort((a, b) => a - b)[7].toFixed(1);
          gpuWindow.length = 0;
        }
      });

      if (pacing) {
        // Measure only once the garage is in and the boot has played.
        if (!ready && garageRoot.current && useSite.getState().bootDone) {
          ready = true;
          g.rewarm();
        }
        // While a tier change waits for a still camera, the old tier is not judged again.
        if (ready && interval > 0 && !pending) {
          const next = g.observe(interval);
          if (next) {
            halfRate = next.halfRate;
            canvas.dataset.rate = halfRate ? "half" : "full";
            if (next.tier !== tier) {
              pending = next.tier;
              pendingAt = now;
            }
          }
        }
      }

      if (!dueForRender(lastRender < 0 ? Infinity : now - lastRender, g.refreshPeriod, halfRate)) return;
      const step = lastRender < 0 ? 1 / 60 : Math.min(MAX_STEP, (now - lastRender) / 1000);
      lastRender = now;
      this.clock += step;
      const timed = rendered++ % GPU_SAMPLE_EVERY === 0;
      if (timed) gpu.begin();
      advance(this.clock);
      if (timed) gpu.end();

      if (pending) {
        if (cameraState.moving) stillAt = -1;
        else if (stillAt < 0) stillAt = now;
        if ((stillAt >= 0 && now - stillAt >= STILL_MS) || now - pendingAt >= PENDING_MAX_MS) {
          const next = pending;
          pending = null;
          stillAt = -1;
          g.rewarm();
          onTier(next);
        }
      }
    };

    gsap.ticker.add(tick);
    return () => {
      gsap.ticker.remove(tick);
      gpu.dispose();
    };
  }
}

/**
 * Drives the canvas (frameloop "never") from the shared GSAP ticker, after
 * Lenis has scrolled and ScrollTrigger has written the rail to the store,
 * so the page, the camera and the DOM screens all move on the same frame.
 * The scene clock steps by the frame's own timestamp. It also runs the
 * pacing governor (see quality.ts) and applies its decisions: half-rate
 * rendering at once, tier changes when the camera is still.
 */
export function FrameDriver({ active, tier, pacing, onTier }: FrameDriverProps) {
  const advance = useThree((s) => s.advance);
  const gl = useThree((s) => s.gl);
  const loop = useRef<SceneLoop | null>(null);

  useEffect(() => {
    loop.current ??= new SceneLoop();
    loop.current.configure({ tier, pacing, onTier }, gl.domElement);
  }, [tier, pacing, onTier, gl]);

  useEffect(() => {
    if (!active) return;
    loop.current ??= new SceneLoop();
    return loop.current.start(gl, advance);
  }, [active, advance, gl]);

  return null;
}
