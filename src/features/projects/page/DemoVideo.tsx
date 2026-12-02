"use client";

import { useEffect, useRef } from "react";
import { track } from "@/lib/telemetry";

/**
 * The demo screen recording. Nothing is downloaded until the visitor presses
 * play (preload="none"); the poster holds the frame's exact size. Starts
 * muted (the recordings have no narration). Pauses when the page is hidden by
 * navigation, since hidden routes stay mounted.
 */
export function DemoVideo({
  src,
  poster,
  width,
  height,
  describedBy,
  label,
}: {
  src: string;
  poster?: string;
  width: number;
  height: number;
  describedBy: string;
  label: string;
}) {
  const ref = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = ref.current;
    return () => {
      video?.pause();
    };
  }, []);

  return (
    <video
      ref={ref}
      className="block h-auto w-full rounded-sm border border-rule bg-panel"
      width={width}
      height={height}
      poster={poster}
      controls
      muted
      playsInline
      preload="none"
      aria-label={label}
      aria-describedby={describedBy}
      onPlay={() => track("video_play", { video: label.slice(0, 60) })}
    >
      <source src={src} type="video/mp4" />
    </video>
  );
}
