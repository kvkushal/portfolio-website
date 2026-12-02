"use client";

import { useRef } from "react";
import type { ProjectScreenName } from "./sizes";
import { pollAt, POLL_SECONDS, simClock, type StreamProfile } from "../mini/hls-model";
import { useLoop } from "../mini/loop";
import { span } from "../mini/math";
import { ScreenSurface } from "./Surface";

/**
 * SCREEN_TV_1 to SCREEN_TV_4 (1280 × 720 each): the HLS Monitor wall. Each TV
 * shows a test pattern standing in for the stream's picture and the monitor's
 * overlay: media sequence, last poll and health score. TV 3's playlist goes
 * stale every cycle: its picture freezes, the sequence stops, the score drops
 * at once and recovers as the penalty decays. All four run on the page clock,
 * so separately mounted TVs stay in step. Simulated streams, badged SIM.
 */

export type TvIndex = 1 | 2 | 3 | 4;

const PROFILES: Record<TvIndex, StreamProfile> = {
  1: { start: 48210, offset: 0, healthy: true },
  2: { start: 1021, offset: 5, healthy: true },
  3: { start: 7730, offset: 2, healthy: false },
  4: { start: 220410, offset: 9, healthy: true },
};

/** One simulated poll per this many real seconds (a 7 s poll shown faster). */
const POLL_VISUAL = 1.1;

const BARS = ["#c0c0c0", "#c0c000", "#00c0c0", "#00c000", "#c000c0", "#c00000", "#0000c0"];
const LOW_BARS = ["#0000c0", "#131313", "#c000c0", "#131313", "#00c0c0", "#131313", "#c0c0c0"];

function Pattern({ index }: { index: TvIndex }) {
  if (index === 1 || index === 3) {
    return (
      <div className="absolute inset-0 flex flex-col">
        <div className="flex flex-[0_0_67%]">
          {BARS.map((c) => (
            <span key={c} className="flex-1" style={{ background: c }} />
          ))}
        </div>
        <div className="flex flex-[0_0_8%]">
          {LOW_BARS.map((c, i) => (
            <span key={i} className="flex-1" style={{ background: c }} />
          ))}
        </div>
        <div className="flex flex-1">
          <span className="flex-[0_0_18%] bg-[#00214c]" />
          <span className="flex-[0_0_18%] bg-[#ebebeb]" />
          <span className="flex-[0_0_18%] bg-[#32006a]" />
          <span className="flex-1 bg-[#131313]" />
          <span className="flex-[0_0_6%] bg-[#090909]" />
          <span className="flex-[0_0_6%] bg-[#1d1d1d]" />
        </div>
      </div>
    );
  }
  if (index === 2) {
    return (
      <div className="absolute inset-0 bg-[#1a1d21]">
        <div className="absolute inset-0 grid grid-cols-16 grid-rows-9">
          {Array.from({ length: 144 }, (_, i) => (
            <span key={i} className={(i + Math.floor(i / 16)) % 2 ? "bg-[#2b3036]" : "bg-[#1f2328]"} />
          ))}
        </div>
        <div className="absolute top-1/2 left-1/2 h-[420px] w-[420px] -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-[#cfd3d8]" />
        <div className="absolute top-1/2 left-1/2 h-[3px] w-[520px] -translate-x-1/2 -translate-y-1/2 bg-[#cfd3d8]" />
        <div className="absolute top-1/2 left-1/2 h-[520px] w-[3px] -translate-x-1/2 -translate-y-1/2 bg-[#cfd3d8]" />
      </div>
    );
  }
  return (
    <div className="absolute inset-0 flex bg-[#101214]">
      {Array.from({ length: 11 }, (_, i) => (
        <span key={i} className="flex-1" style={{ background: `rgb(${i * 23} ${i * 23} ${i * 23})` }} />
      ))}
    </div>
  );
}

export function TvScreen({ index, active }: { index: TvIndex; active: boolean }) {
  const profile = PROFILES[index];
  const name: ProjectScreenName = `SCREEN_TV_${index}`;
  const root = useRef<HTMLDivElement>(null);
  const moving = useRef<HTMLDivElement>(null);
  const frameNo = useRef<HTMLSpanElement>(null);
  const seq = useRef<HTMLSpanElement>(null);
  const seqNote = useRef<HTMLParagraphElement>(null);
  const clock = useRef<HTMLSpanElement>(null);
  const score = useRef<HTMLSpanElement>(null);
  const ring = useRef<SVGCircleElement>(null);
  const status = useRef<HTMLSpanElement>(null);
  const live = useRef<HTMLSpanElement>(null);
  const banner = useRef<HTMLDivElement>(null);
  const frozenAt = useRef<number | null>(null);
  const lastPoll = useRef(-1);

  const frame = (t: number) => {
    const k = Math.floor(t / POLL_VISUAL);
    const poll = pollAt(k, profile);

    // The picture freezes while the playlist is stale.
    if (poll.stale && frozenAt.current === null) frozenAt.current = t;
    if (!poll.stale) frozenAt.current = null;
    const pictureT = frozenAt.current ?? t;
    if (moving.current) moving.current.style.transform = `translateX(${(((pictureT * 220) % 1480) - 100).toFixed(1)}px)`;
    if (frameNo.current) frameNo.current.textContent = String(Math.floor(pictureT * 25) % 100000).padStart(6, "0");
    if (banner.current) {
      const since = frozenAt.current === null ? 0 : t - frozenAt.current;
      banner.current.style.opacity = poll.stale ? span(since, 0.1, 0.4).toFixed(3) : "0";
    }

    if (k === lastPoll.current) return;
    lastPoll.current = k;
    if (seq.current) seq.current.textContent = String(poll.sequence);
    if (seqNote.current) seqNote.current.textContent = poll.stale ? "no change since last poll" : `+${poll.advanced} since last poll`;
    if (clock.current) clock.current.textContent = simClock(k);
    if (score.current) score.current.textContent = String(poll.health);
    const color = poll.health >= 85 ? "#2fd07a" : poll.health >= 60 ? "#ffb020" : "#ff3b3b";
    if (ring.current) {
      ring.current.setAttribute("stroke", color);
      ring.current.setAttribute("stroke-dashoffset", (339.3 * (1 - poll.health / 100)).toFixed(1));
    }
    if (status.current) {
      status.current.textContent = poll.stale ? "Stale" : poll.health >= 85 ? "Healthy" : "Recovering";
      status.current.style.color = color;
    }
    if (live.current) {
      live.current.textContent = poll.stale ? "Stale" : "Live";
      live.current.style.background = poll.stale ? "#ffb020" : "#2fd07a";
    }
  };

  useLoop(root, frame, { active, stillAt: index === 3 ? 10 * POLL_VISUAL : 4, clock: "wall" });

  return (
    <ScreenSurface
      name={name}
      label={`HLS Monitor, stream ${index}: test pattern with the media sequence, last poll and health score.`}
      className="bg-black font-sans text-white"
    >
      <div ref={root} className="absolute inset-0">
        <Pattern index={index} />
        <div ref={moving} className="absolute top-[37%] h-[120px] w-[64px] bg-white/85 mix-blend-difference" />
        <div className="absolute top-[47%] left-1/2 -translate-x-1/2 rounded-[4px] bg-black/80 px-4 py-2 font-mono text-[30px] tracking-[0.08em]">
          <span ref={frameNo} className="tabular">
            000000
          </span>
        </div>

        <div
          ref={banner}
          className="absolute top-[22%] left-1/2 -translate-x-1/2 rounded-[6px] border-[3px] border-[#ffb020] bg-black/85 px-8 py-4 text-center opacity-0"
        >
          <p className="font-mono text-[34px] leading-none font-semibold tracking-[0.12em] text-[#ffb020] uppercase">Stale playlist</p>
          <p className="mt-2 font-mono text-[20px] text-white/80">Media sequence not advancing</p>
        </div>

        <div className="absolute top-0 left-0 flex items-center gap-4 rounded-br-[10px] bg-black/75 px-7 py-5">
          <span className="text-[30px] leading-none font-semibold">Stream {index}</span>
          <span ref={live} className="rounded-[4px] bg-[#2fd07a] px-2.5 py-1 font-mono text-[17px] leading-none font-semibold tracking-[0.1em] text-black uppercase">
            Live
          </span>
        </div>

        <div className="absolute top-5 right-5 flex items-center gap-4 rounded-[12px] bg-black/75 py-3 pr-6 pl-3">
          <span className="relative grid h-[124px] w-[124px] place-items-center">
            <svg viewBox="0 0 124 124" className="absolute inset-0 -rotate-90">
              <circle cx={62} cy={62} r={54} fill="none" stroke="#ffffff22" strokeWidth={9} />
              <circle
                ref={ring}
                cx={62}
                cy={62}
                r={54}
                fill="none"
                stroke="#2fd07a"
                strokeWidth={9}
                strokeLinecap="round"
                strokeDasharray="339.3"
                strokeDashoffset="0"
              />
            </svg>
            <span ref={score} className="tabular font-mono text-[44px] leading-none font-medium">
              100
            </span>
          </span>
          <span className="flex flex-col">
            <span ref={status} className="text-[26px] leading-none font-semibold text-[#2fd07a]">
              Healthy
            </span>
            <span className="mt-2 text-[18px] text-white/70">Health score</span>
          </span>
        </div>

        <div className="absolute inset-x-0 bottom-0 flex items-end justify-between bg-black/80 px-7 py-5">
          <div>
            <p className="font-mono text-[26px] leading-none">
              <span className="text-white/60">#EXT-X-MEDIA-SEQUENCE:</span>
              <span ref={seq} className="tabular">
                {profile.start}
              </span>
            </p>
            <p ref={seqNote} className="mt-2.5 font-mono text-[19px] text-white/70">
              +1 since last poll
            </p>
          </div>
          <p className="text-right font-mono text-[19px] leading-snug text-white/70">
            Poll every {POLL_SECONDS} s · t+<span ref={clock}>00:00</span>
            <br />
            SIM
          </p>
        </div>
      </div>
    </ScreenSurface>
  );
}
