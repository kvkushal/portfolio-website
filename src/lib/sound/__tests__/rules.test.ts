import { describe, expect, it } from "vitest";
import { CHAPTER_IDS } from "@/content/types";
import {
  AlertTracker,
  BleepGate,
  ChapterLockIn,
  HoverGate,
  HOVER_SCROLL_QUIET_MS,
  JourneyTracker,
  LOCK_IN_MS,
  motifFor,
  PacketTracker,
  Throttle,
  type SimAlertEvent,
  type SimView,
} from "../rules";

describe("Throttle", () => {
  it("lets a key through once per gap", () => {
    const t = new Throttle({ a: 100 });
    expect(t.take("a", 0)).toBe(true);
    expect(t.take("a", 50)).toBe(false);
    expect(t.take("a", 100)).toBe(true);
    expect(t.take("b", 101)).toBe(true);
    expect(t.take("b", 101)).toBe(true); // no gap configured
  });
});

describe("ChapterLockIn", () => {
  it("never beeps for the boot hand-over at page load", () => {
    const l = new ChapterLockIn(CHAPTER_IDS, "boot");
    l.change("hero", "boot", 0);
    expect(l.poll(LOCK_IN_MS)).toBeNull();
  });

  it("beeps once a chapter has held, with the direction", () => {
    const l = new ChapterLockIn(CHAPTER_IDS, "hero");
    l.change("about", "hero", 0);
    expect(l.poll(LOCK_IN_MS - 50)).toBeNull();
    expect(l.poll(LOCK_IN_MS)).toBe("lap-forward");
    l.change("hero", "about", 1000);
    expect(l.poll(1000 + LOCK_IN_MS)).toBe("lap-back");
  });

  it("a fly-through across many chapters beeps once, at the end", () => {
    const l = new ChapterLockIn(CHAPTER_IDS, "hero");
    let now = 0;
    const path = ["about", "experience", "projects", "halo", "g2p", "detectai"] as const;
    let prev: (typeof CHAPTER_IDS)[number] = "hero";
    const beeps: string[] = [];
    for (const c of path) {
      l.change(c, prev, now);
      prev = c;
      now += 60; // each chapter passes in 60 ms
      const b = l.poll(now);
      if (b) beeps.push(b);
    }
    const b = l.poll(now + LOCK_IN_MS);
    if (b) beeps.push(b);
    expect(beeps).toEqual(["lap-forward"]);
  });

  it("going there and straight back is silent", () => {
    const l = new ChapterLockIn(CHAPTER_IDS, "hero");
    l.change("about", "hero", 0);
    l.change("hero", "about", 50);
    expect(l.poll(50 + LOCK_IN_MS)).toBeNull();
  });
});

function view(t: number, log: SimAlertEvent[], responders: SimView["responders"] = []): SimView {
  return { t, alertLog: [...log].reverse(), responders };
}

const ev = (id: number, type: string, priority: number, event: SimAlertEvent["event"], responderId = "HALO-02"): SimAlertEvent => ({
  id,
  type,
  priority,
  event,
  responderId,
});

describe("AlertTracker", () => {
  it("ignores what was logged before it started watching", () => {
    const a = new AlertTracker();
    expect(a.ingest(view(240, [ev(1, "FALL", 0, "raised")]))).toBeNull();
    expect(a.ingest(view(241, [ev(1, "FALL", 0, "raised")]))).toBeNull();
  });

  it("maps alert types to motif families", () => {
    expect(motifFor("FALL")).toBe("halo-fall");
    expect(motifFor("NO_MOTION")).toBe("halo-still");
    expect(motifFor("CO")).toBe("halo-gas");
    expect(motifFor("FIRE_SUSPECTED")).toBe("halo-gas");
    expect(motifFor("HR")).toBe("halo-vitals");
    expect(motifFor("HEAT")).toBe("halo-vitals");
    expect(motifFor("ARM_LINK")).toBe("halo-device");
    expect(motifFor("LINK")).toBe("halo-link");
    expect(motifFor("SOMETHING_NEW")).toBeNull();
  });

  it("plays new alerts and escalations, not downgrades or re-logs", () => {
    const a = new AlertTracker();
    const log: SimAlertEvent[] = [];
    a.ingest(view(0, log));
    log.push(ev(1, "CO", 1, "raised", "HALO-01"));
    expect(a.ingest(view(1, log))).toEqual({ cue: "halo-gas", priority: 1 });
    log.push(ev(2, "CO", 0, "changed", "HALO-01"));
    expect(a.ingest(view(2, log))).toEqual({ cue: "halo-gas", priority: 0 });
    log.push(ev(3, "CO", 1, "changed", "HALO-01"));
    expect(a.ingest(view(3, log))).toBeNull();
    log.push(ev(4, "CO", 1, "ongoing", "HALO-01"));
    expect(a.ingest(view(4, log))).toBeNull();
    log.push(ev(5, "CO", 1, "cleared", "HALO-01"));
    expect(a.ingest(view(5, log))).toEqual({ cue: "halo-clear", priority: 1 });
  });

  it("the most urgent alert of a batch wins", () => {
    const a = new AlertTracker();
    const log: SimAlertEvent[] = [];
    a.ingest(view(0, log));
    log.push(ev(1, "ARM_LINK", 1, "raised"), ev(2, "FALL", 0, "raised"), ev(3, "HR", 1, "raised"));
    expect(a.ingest(view(1, log))).toEqual({ cue: "halo-fall", priority: 0 });
  });

  it("starts over when the simulation is reset", () => {
    const a = new AlertTracker();
    a.ingest(view(300, [ev(40, "HR", 1, "raised")]));
    // reset: time and ids start again from the preroll
    expect(a.ingest(view(240, [ev(3, "FALL", 0, "raised")]))).toBeNull();
    expect(a.ingest(view(241, [ev(3, "FALL", 0, "raised"), ev(4, "LINK", 1, "raised", "HALO-01")]))).toEqual({
      cue: "halo-link",
      priority: 1,
    });
  });
});

describe("PacketTracker", () => {
  const r = (id: string, lastPacketT: number | null, priority = 2) => ({
    id,
    lastPacketT,
    live: lastPacketT === null ? null : { priority },
    activeAlerts: [],
  });

  it("counts packets that arrived since the last snapshot", () => {
    const p = new PacketTracker();
    expect(p.ingest(view(240, [], [r("HALO-01", 236), r("HALO-02", 238)]))).toEqual({ packets: 0, p0: false });
    expect(p.ingest(view(241, [], [r("HALO-01", 241), r("HALO-02", 238)]))).toEqual({ packets: 1, p0: false });
    expect(p.ingest(view(242, [], [r("HALO-01", 241), r("HALO-02", 242, 0)]))).toEqual({ packets: 1, p0: true });
    expect(p.ingest(view(243, [], [r("HALO-01", 241), r("HALO-02", 242)]))).toEqual({ packets: 0, p0: false });
  });

  it("a reset (times going backwards) is not a packet", () => {
    const p = new PacketTracker();
    p.ingest(view(400, [], [r("HALO-01", 400)]));
    expect(p.ingest(view(240, [], [r("HALO-01", 238)]))).toEqual({ packets: 0, p0: false });
  });
});

describe("HoverGate", () => {
  it("ticks when the pointer moves onto a row", () => {
    const g = new HoverGate();
    g.move(10, 10, 1000);
    expect(g.enter("row-1", 1010)).toBe(true);
  });

  it("moving inside one row ticks once", () => {
    const g = new HoverGate();
    g.move(10, 10, 1000);
    expect(g.enter("row-1", 1005)).toBe(true);
    g.move(12, 11, 1010);
    expect(g.enter("row-1", 1015)).toBe(false);
  });

  it("content scrolling under a still pointer never ticks", () => {
    const g = new HoverGate();
    g.move(10, 10, 1000);
    // the page scrolls; the browser re-fires hover on whatever is under the pointer
    g.scroll(1500);
    g.move(10, 10, 1510); // synthetic move at the same position
    expect(g.enter("row-2", 1520)).toBe(false);
    // a real move after the scroll has settled does tick
    g.move(40, 12, 1500 + HOVER_SCROLL_QUIET_MS + 5);
    expect(g.enter("row-3", 1500 + HOVER_SCROLL_QUIET_MS + 10)).toBe(true);
  });

  it("no tick without recent movement", () => {
    const g = new HoverGate();
    g.move(10, 10, 0);
    expect(g.enter("row-1", 2000)).toBe(false);
  });

  it("leaving and coming back ticks again", () => {
    const g = new HoverGate();
    g.move(1, 1, 0);
    expect(g.enter("row-1", 5)).toBe(true);
    g.leave();
    g.move(2, 2, 100);
    expect(g.enter("row-1", 105)).toBe(true);
  });
});

describe("JourneyTracker", () => {
  const starts = [
    ["espnow", 0.6],
    ["lora", 0.68],
    ["usb", 0.8],
    ["handoff", 0.9],
  ] as const;

  it("plays each hop as the damped progress crosses its start, going forward", () => {
    const j = new JourneyTracker(starts);
    j.step(true, 0.5, 0);
    const hits: string[] = [];
    for (let i = 0; i < 200; i++) {
      const hop = j.step(true, 0.95, 1 / 30);
      if (hop) hits.push(hop);
    }
    // a fast scroll to 0.95: the damped value still walks through every window
    expect(hits).toEqual(["espnow", "lora", "usb", "handoff"]);
  });

  it("is silent going backwards and outside the chapter", () => {
    const j = new JourneyTracker(starts);
    j.step(true, 0.95, 0);
    for (let i = 0; i < 100; i++) expect(j.step(true, 0.5, 1 / 30)).toBeNull();
    const k = new JourneyTracker(starts);
    k.step(false, 0, 0);
    for (let i = 0; i < 100; i++) expect(k.step(false, 0.95, 1 / 30)).toBeNull();
  });
});

describe("BleepGate", () => {
  it("bleeps as the mouth opens widest, at most every 180 ms", () => {
    const b = new BleepGate();
    expect(b.feed(1, 0)).toBe("mark");
    expect(b.feed(0.04, 30)).toBeNull();
    expect(b.feed(1, 100)).toBeNull(); // too soon
    expect(b.feed(0.16, 150)).toBeNull();
    expect(b.feed(0.7, 200)).toBeNull(); // "e" is not wide enough
    expect(b.feed(0.16, 230)).toBeNull();
    expect(b.feed(0.82, 260)).toBe("space");
    expect(b.feed(1, 290)).toBeNull(); // still open, not a new opening
  });
});
