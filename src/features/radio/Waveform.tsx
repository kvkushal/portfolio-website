"use client";

import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import { radioSignal } from "./signal";

/**
 * A thin oscilloscope trace for the radio. Flat on standby, a slow sweep
 * while Chip waits for the model, and a voice-like trace while Chip speaks,
 * its loudness taken from the mouth shapes of the text being revealed.
 *
 * Drawn on a canvas from its own animation frame loop, which runs only while
 * there is something to animate. No React renders.
 */

const HISTORY = 220;

function cssColor(name: string, fallback: string): string {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
}

function withAlpha(hex: string, alpha: number): string {
  const n = Number.parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha.toFixed(3)})`;
}

export function Waveform({
  active,
  reduced,
  downTone = "p0",
  className,
}: {
  active: boolean;
  reduced: boolean;
  /** Status colour for a dead link: p0 offline, p1 rate limited. */
  downTone?: "p0" | "p1";
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    const colors = {
      signal: cssColor("--color-signal", "#ff5a1f"),
      rule: cssColor("--color-rule", "#23272e"),
      ruleStrong: cssColor("--color-rule-strong", "#343a43"),
      ash: cssColor("--color-ash", "#5e656d"),
      down: downTone === "p1" ? cssColor("--color-p1", "#ffb020") : cssColor("--color-p0", "#ff3b3b"),
    };

    let width = 0;
    let height = 0;
    let raf = 0;
    let running = false;
    let last = 0;
    let phase = 0;
    let level = 0;
    let carry = 0;
    let sweepStart = performance.now();
    const history = new Float32Array(HISTORY);

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = rect.width;
      height = rect.height;
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      paint(performance.now());
    };

    const ticks = () => {
      ctx.fillStyle = colors.rule;
      for (let x = 0; x <= width; x += 24) ctx.fillRect(Math.round(x), height - 3, 1, 3);
    };

    const baseline = (color: string, alpha = 1) => {
      ctx.globalAlpha = alpha;
      ctx.fillStyle = color;
      ctx.fillRect(0, Math.round(height / 2), width, 1);
      ctx.globalAlpha = 1;
    };

    const paint = (now: number) => {
      ctx.clearRect(0, 0, width, height);
      ticks();
      const mode = radioSignal.mode;
      if (mode === "down") return baseline(colors.down, 0.55);

      if (mode === "waiting") {
        baseline(colors.ruleStrong);
        if (reduced) return;
        // A short bright segment sweeping across: the channel is open, waiting for a reply.
        const t = ((now - sweepStart) % 1600) / 1600;
        const x = t * (width + 80) - 40;
        const gradient = ctx.createLinearGradient(x - 40, 0, x + 40, 0);
        gradient.addColorStop(0, "rgba(0,0,0,0)");
        gradient.addColorStop(0.5, colors.signal);
        gradient.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = gradient;
        ctx.fillRect(x - 40, Math.round(height / 2) - 0.5, 80, 2);
        return;
      }

      const energy = history.reduce((max, v) => Math.max(max, v), 0);
      if (energy < 0.01 && level < 0.01) return baseline(colors.ruleStrong);

      // Older samples on the left, the newest at the right edge. Quiet stretches stay
      // the colour of the baseline; the voice is drawn in the accent colour.
      baseline(colors.ruleStrong);
      const mid = height / 2;
      const amp = mid - 3;
      const gradient = ctx.createLinearGradient(0, 0, width, 0);
      for (let k = 0; k <= 16; k++) {
        const env = history[Math.min(HISTORY - 1, Math.round((k / 16) * (HISTORY - 1)))];
        gradient.addColorStop(k / 16, withAlpha(colors.signal, Math.min(1, env * 2.2)));
      }
      ctx.beginPath();
      for (let px = 0; px <= width; px += 1) {
        const i = Math.min(HISTORY - 1, Math.floor((px / width) * (HISTORY - 1)));
        const env = history[i];
        const carrier =
          Math.sin(px * 0.62 + phase) * 0.62 + Math.sin(px * 1.73 - phase * 1.3) * 0.28 + Math.sin(px * 3.9 + phase * 0.7) * 0.1;
        const y = mid + env * amp * carrier;
        if (px === 0) ctx.moveTo(px, y);
        else ctx.lineTo(px, y);
      }
      ctx.strokeStyle = gradient;
      ctx.lineWidth = 1;
      ctx.stroke();
    };

    const frame = (now: number) => {
      const dt = Math.min(64, now - last);
      last = now;
      const target = radioSignal.amplitude(now);
      // Fast attack, slower release, like a level meter.
      const k = 1 - Math.exp(-dt / (target > level ? 28 : 90));
      level += (target - level) * k;
      phase += dt * 0.012;
      // Scroll the history left at about 110 samples a second.
      carry += (dt * 110) / 1000;
      const shift = Math.floor(carry);
      if (shift > 0) {
        carry -= shift;
        history.copyWithin(0, Math.min(shift, HISTORY));
        history.fill(level, Math.max(0, HISTORY - shift));
      }
      paint(now);

      const busy = radioSignal.mode === "waiting" || radioSignal.mode === "speaking";
      const settling = level > 0.005 || history.some((v) => v > 0.005);
      if (active && (busy || settling)) raf = requestAnimationFrame(frame);
      else {
        running = false;
        if (!settling) history.fill(0);
        paint(now);
      }
    };

    const start = () => {
      if (!active || reduced) {
        if (reduced && radioSignal.mode === "speaking") {
          // Reduced motion: a still trace that says "speaking" without moving.
          history.fill(0.55);
          paint(performance.now());
          history.fill(0);
        } else {
          paint(performance.now());
        }
        return;
      }
      if (radioSignal.mode === "waiting") sweepStart = performance.now();
      if (running) return;
      running = true;
      last = performance.now();
      raf = requestAnimationFrame(frame);
    };

    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    resize();
    const unsubscribe = radioSignal.subscribe(start);
    start();

    return () => {
      cancelAnimationFrame(raf);
      running = false;
      observer.disconnect();
      unsubscribe();
    };
  }, [active, reduced, downTone]);

  return <canvas ref={canvasRef} aria-hidden="true" className={cn("block h-7 w-full", className)} />;
}
