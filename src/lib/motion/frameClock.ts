/**
 * The current frame's time in ms: the timestamp that every
 * requestAnimationFrame callback of this frame receives
 * (document.timeline.currentTime), or performance.now() where that is not a
 * number.
 *
 * GSAP's ticker reads Date.now() when its callback runs, which is rounded to
 * whole milliseconds and includes however late the callback started. Lenis
 * and the scene step from this clock instead, so a 120 Hz display gets even
 * 8.33 ms steps rather than a mix of 8 and 9.
 */
export function frameTime(): number {
  if (typeof document !== "undefined") {
    const t = document.timeline?.currentTime;
    if (typeof t === "number") return t;
  }
  return performance.now();
}
