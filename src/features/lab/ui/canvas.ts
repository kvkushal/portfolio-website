"use client";

/** Canvas and animation helpers shared by the lab tools. */

export interface CanvasSize {
  /** CSS pixels */
  w: number;
  h: number;
  dpr: number;
}

/** Match the backing store to the element's CSS size times the device pixel ratio; draw in CSS pixels. */
export function fitCanvas(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D): CanvasSize {
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  const w = Math.max(1, Math.round(canvas.clientWidth));
  const h = Math.max(1, Math.round(canvas.clientHeight));
  const bw = Math.round(w * dpr);
  const bh = Math.round(h * dpr);
  if (canvas.width !== bw || canvas.height !== bh) {
    canvas.width = bw;
    canvas.height = bh;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { w, h, dpr };
}

/** Position for a line of lineWidth CSS px so its edges land on device pixels. */
export function crisp(v: number, dpr: number, lineWidth = 1): number {
  const device = Math.round(lineWidth * dpr);
  const snapped = Math.round(v * dpr);
  return (device % 2 === 1 ? snapped + 0.5 : snapped) / dpr;
}

export interface Palette {
  night: string;
  panel: string;
  panel2: string;
  rule: string;
  ruleStrong: string;
  paper: string;
  mist: string;
  ash: string;
  signal: string;
  signalDim: string;
  p0: string;
  p1: string;
  p2: string;
  mono: string;
}

const FALLBACK: Palette = {
  night: "#0a0b0d",
  panel: "#111317",
  panel2: "#171a1f",
  rule: "#23272e",
  ruleStrong: "#343a43",
  paper: "#ecedee",
  mist: "#9aa1a9",
  ash: "#5e656d",
  signal: "#ff5a1f",
  signalDim: "#b8441b",
  p0: "#ff3b3b",
  p1: "#ffb020",
  p2: "#2fd07a",
  mono: "ui-monospace, monospace",
};

/** Design tokens from globals.css, for drawing on canvas. */
export function readPalette(): Palette {
  const css = getComputedStyle(document.documentElement);
  const v = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  return {
    night: v("--color-night", FALLBACK.night),
    panel: v("--color-panel", FALLBACK.panel),
    panel2: v("--color-panel-2", FALLBACK.panel2),
    rule: v("--color-rule", FALLBACK.rule),
    ruleStrong: v("--color-rule-strong", FALLBACK.ruleStrong),
    paper: v("--color-paper", FALLBACK.paper),
    mist: v("--color-mist", FALLBACK.mist),
    ash: v("--color-ash", FALLBACK.ash),
    signal: v("--color-signal", FALLBACK.signal),
    signalDim: v("--color-signal-dim", FALLBACK.signalDim),
    p0: v("--color-p0", FALLBACK.p0),
    p1: v("--color-p1", FALLBACK.p1),
    p2: v("--color-p2", FALLBACK.p2),
    mono: v("--font-mono", FALLBACK.mono),
  };
}

export interface Loop {
  /** Run while true; the loop also stops while the tab is hidden or the element is off screen. */
  setRunning(on: boolean): void;
  /** Draw once without advancing (after a resize or a setting change while paused). */
  redraw(): void;
  dispose(): void;
}

/**
 * requestAnimationFrame loop that only runs while the element is near the
 * viewport, the document is visible and the caller wants it running.
 * tick gets the elapsed seconds (capped at 0.1 s) and draw renders.
 */
export function createLoop(el: Element, tick: (dtS: number) => void, draw: () => void): Loop {
  let raf = 0;
  let last = 0;
  let wanted = true;
  let onScreen = false;
  let pageVisible = document.visibilityState === "visible";

  const frame = (now: number) => {
    const dt = last === 0 ? 1 / 60 : Math.min(0.1, (now - last) / 1000);
    last = now;
    tick(dt);
    draw();
    raf = requestAnimationFrame(frame);
  };
  const update = () => {
    const go = wanted && onScreen && pageVisible;
    if (go && raf === 0) {
      last = 0;
      raf = requestAnimationFrame(frame);
    } else if (!go && raf !== 0) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  };
  const io = new IntersectionObserver(
    (entries) => {
      onScreen = entries.some((e) => e.isIntersecting);
      update();
    },
    { rootMargin: "120px 0px" },
  );
  io.observe(el);
  const onVis = () => {
    pageVisible = document.visibilityState === "visible";
    update();
  };
  document.addEventListener("visibilitychange", onVis);

  return {
    setRunning(on) {
      wanted = on;
      update();
    },
    redraw() {
      draw();
    },
    dispose() {
      io.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      if (raf !== 0) cancelAnimationFrame(raf);
      raf = 0;
    },
  };
}
