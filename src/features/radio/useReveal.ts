"use client";

import { useEffect, useRef, useState } from "react";
import { advance, revealRate, takePhrases } from "./reveal";
import { radioSignal } from "./signal";
import { patchChipTurn, type ChipTurn } from "./store";

/** React gets at most this many updates a second while text is revealed. */
const COMMIT_MS = 50;

/**
 * Reveals a Chip answer at reading pace and speaks each phrase as it appears
 * (waveform and Chip's mouth). Returns how many characters to show. Runs one
 * animation-frame loop per unrevealed answer and commits to React at most
 * 20 times a second. Reduced motion shows the text at once.
 */
export function useReveal(turn: ChipTurn, reduced: boolean): number {
  const [visible, setVisible] = useState(() => (turn.revealed ? turn.text.length : 0));
  const latest = useRef(turn);

  useEffect(() => {
    latest.current = turn;
  }, [turn]);

  const { id, revealed } = turn;

  useEffect(() => {
    if (revealed) return;

    const finished = (t: ChipTurn) => t.status === "done" || t.status === "error" || t.status === "stopped";

    if (reduced) {
      // No pacing; show text as it arrives and mark it done when the answer is.
      const show = () => {
        const t = latest.current;
        setVisible(t.text.length);
        if (finished(t)) {
          if (t.text && t.status !== "stopped") radioSignal.speak(t.text.slice(0, 160), 900);
          patchChipTurn(t.id, { revealed: true });
          return true;
        }
        return false;
      };
      if (show()) return;
      const timer = window.setInterval(() => {
        if (show()) window.clearInterval(timer);
      }, 120);
      return () => window.clearInterval(timer);
    }

    const s = { cursor: 0, visible: 0, pending: "", committedAt: 0 };
    let last = performance.now();
    let raf = 0;

    const tick = (now: number) => {
      const t = latest.current;
      const dt = Math.min(100, now - last);
      last = now;

      if (t.status === "stopped") {
        // Keep what the visitor saw, drop the rest.
        const shown = t.text.slice(0, s.visible);
        setVisible(shown.length);
        patchChipTurn(t.id, { text: shown, revealed: true });
        return;
      }

      const complete = finished(t);
      const step = advance(t.text, s.cursor, dt, complete);
      s.cursor = step.cursor;
      if (step.visible > s.visible) {
        const fresh = t.text.slice(s.visible, step.visible);
        s.visible = step.visible;
        const done = complete && s.visible >= t.text.length;
        const { phrases, rest } = takePhrases(s.pending + fresh, done);
        s.pending = rest;
        const cps = revealRate(t.text.length - s.cursor);
        for (const phrase of phrases) radioSignal.speak(phrase, Math.max(180, (phrase.length / cps) * 1000));
        if (now - s.committedAt >= COMMIT_MS || done) {
          s.committedAt = now;
          setVisible(s.visible);
        }
      }

      if (complete && s.visible >= t.text.length) {
        setVisible(t.text.length);
        patchChipTurn(t.id, { revealed: true });
        return;
      }
      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [id, revealed, reduced]);

  return revealed ? turn.text.length : visible;
}
