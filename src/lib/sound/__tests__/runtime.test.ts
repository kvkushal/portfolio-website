import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The autoplay and privacy rules of the site's sound, in a fake browser:
 * no AudioContext before the visitor turns sound on, the context made inside
 * the toggle, the preference written only by toggles, and a saved "on"
 * waiting for the first gesture.
 */

const director = {
  activate: vi.fn(),
  deactivate: vi.fn(async () => {}),
  setHidden: vi.fn(),
  play: vi.fn(),
  stats: vi.fn(),
  mixer: {},
};

vi.mock("../director", () => ({ createDirector: vi.fn(() => director) }));

type Listener = (e: Event) => void;

class Target {
  private readonly map = new Map<string, Set<Listener>>();
  addEventListener(type: string, fn: Listener) {
    if (!this.map.has(type)) this.map.set(type, new Set());
    this.map.get(type)!.add(fn);
  }
  removeEventListener(type: string, fn: Listener) {
    this.map.get(type)?.delete(fn);
  }
  emit(type: string, extra: Record<string, unknown> = {}) {
    const e = { type, ...extra } as unknown as Event;
    for (const fn of [...(this.map.get(type) ?? [])]) fn(e);
  }
  count(type: string) {
    return this.map.get(type)?.size ?? 0;
  }
}

let constructed = 0;

class FakeAudioContext extends Target {
  state: "suspended" | "running" = "running";
  constructor() {
    super();
    constructed += 1;
  }
  resume = vi.fn(async () => {
    this.state = "running";
  });
  suspend = vi.fn(async () => {
    this.state = "suspended";
  });
}

function storage() {
  const m = new Map<string, string>();
  return {
    m,
    getItem: vi.fn((k: string) => m.get(k) ?? null),
    setItem: vi.fn((k: string, v: string) => void m.set(k, v)),
  };
}

let win: Target & { AudioContext?: unknown; localStorage: ReturnType<typeof storage> };
let doc: Target & { visibilityState: "visible" | "hidden" };

async function load() {
  vi.resetModules();
  const store = await import("@/lib/store");
  const runtime = await import("../runtime");
  return { useSite: store.useSite, ...runtime };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  constructed = 0;
  for (const fn of [director.activate, director.deactivate, director.setHidden]) fn.mockClear();
  win = Object.assign(new Target(), { AudioContext: FakeAudioContext, localStorage: storage() });
  doc = Object.assign(new Target(), { visibilityState: "visible" as const });
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", doc);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("sound runtime", () => {
  it("makes no AudioContext for a visitor who has not turned sound on", async () => {
    const { startSoundRuntime, useSite } = await load();
    startSoundRuntime();
    win.emit("pointerdown");
    win.emit("keydown", { key: "a" });
    doc.emit("visibilitychange");
    useSite.getState().setChapter("halo");
    useSite.getState().setRadioOpen(true);
    await flush();
    expect(constructed).toBe(0);
    expect(win.localStorage.setItem).not.toHaveBeenCalled();
  });

  it("the toggle makes exactly one context, inside the call, and saves the choice", async () => {
    const { startSoundRuntime, toggleSound } = await load();
    startSoundRuntime();
    toggleSound(true);
    expect(constructed).toBe(1); // synchronously: still inside the click
    expect(win.localStorage.m.get("kv-sound")).toBe("on");
    await flush();
    expect(director.activate).toHaveBeenCalledWith("toggle");
    toggleSound(false);
    expect(win.localStorage.m.get("kv-sound")).toBe("off");
    expect(director.deactivate).toHaveBeenCalledTimes(1);
    toggleSound(true);
    await flush();
    expect(constructed).toBe(1); // reused, never a second context
    expect(director.activate).toHaveBeenCalledTimes(2);
  });

  it("the palette's sound command counts as the visitor's toggle", async () => {
    const { startSoundRuntime, useSite } = await load();
    startSoundRuntime();
    useSite.getState().setSoundOn(true);
    expect(constructed).toBe(1);
    expect(win.localStorage.m.get("kv-sound")).toBe("on");
  });

  it("a saved 'on' shows On at once but waits for the first gesture", async () => {
    win.localStorage.m.set("kv-sound", "on");
    const { startSoundRuntime, useSite } = await load();
    startSoundRuntime();
    expect(useSite.getState().soundOn).toBe(true);
    expect(constructed).toBe(0);
    // restoring is not a toggle: nothing is written
    expect(win.localStorage.setItem).not.toHaveBeenCalled();
    // a lone modifier key does not count as a gesture
    win.emit("keydown", { key: "Shift" });
    expect(constructed).toBe(0);
    win.emit("pointerdown");
    expect(constructed).toBe(1);
    await flush();
    expect(director.activate).toHaveBeenCalledWith("restore");
    expect(win.count("pointerdown")).toBe(0); // listeners removed once running
  });

  it("a saved 'off' changes nothing", async () => {
    win.localStorage.m.set("kv-sound", "off");
    const { startSoundRuntime, useSite } = await load();
    startSoundRuntime();
    win.emit("pointerdown");
    expect(useSite.getState().soundOn).toBe(false);
    expect(constructed).toBe(0);
  });

  it("hiding the tab hands over to the director, which suspends", async () => {
    const { startSoundRuntime, toggleSound } = await load();
    startSoundRuntime();
    toggleSound(true);
    await flush();
    doc.visibilityState = "hidden";
    doc.emit("visibilitychange");
    expect(director.setHidden).toHaveBeenCalledWith(true);
    doc.visibilityState = "visible";
    doc.emit("visibilitychange");
    expect(director.setHidden).toHaveBeenLastCalledWith(false);
  });

  it("a browser without Web Audio stays silent without errors", async () => {
    win.AudioContext = undefined;
    const { startSoundRuntime, toggleSound } = await load();
    startSoundRuntime();
    expect(() => toggleSound(true)).not.toThrow();
    await flush();
    expect(director.activate).not.toHaveBeenCalled();
  });
});

describe("sound runtime under a remount", () => {
  it("a restored 'on' still waits for (and answers) the first gesture after StrictMode's double mount", async () => {
    win.localStorage.m.set("kv-sound", "on");
    const { startSoundRuntime } = await load();
    const stop = startSoundRuntime();
    stop(); // StrictMode: mount, unmount
    startSoundRuntime(); // and mount again
    expect(constructed).toBe(0);
    win.emit("pointerdown");
    expect(constructed).toBe(1);
    await flush();
    expect(director.activate).toHaveBeenCalledWith("restore");
  });
});
