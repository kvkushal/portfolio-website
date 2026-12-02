"use client";

import { useEffect, useRef } from "react";

const format = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Kolkata",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});

/**
 * The time in Bengaluru, ticking each second. Rendered as placeholder dashes
 * on the server and written straight to the DOM on the client, so the page
 * stays static and the clock never re-renders React.
 */
export function IstClock({ className }: { className?: string }) {
  const ref = useRef<HTMLTimeElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let timer = 0;
    const tick = () => {
      const now = new Date();
      el.textContent = format.format(now);
      el.dateTime = now.toISOString();
      // Land on the next whole second.
      timer = window.setTimeout(tick, 1000 - (now.getTime() % 1000) + 5);
    };
    tick();
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <time ref={ref} className={className} suppressHydrationWarning>
      --:--:--
    </time>
  );
}
