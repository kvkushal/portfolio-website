import { describe, expect, it } from "vitest";
import {
  BODY_DEFAULTS,
  POINTER_G,
  angleBetween,
  createDeviceMeter,
  createFallDetector,
  createPointerMeter,
  knockBody,
  riseBody,
  stepBody,
  upFromOrientation,
  uprightBody,
  type BodyParams,
  type BodyState,
  type FallEvent,
  type PointerReading,
} from "./fall";
import { REST_ANGLE, TIP_ANGLE } from "./geometry";

const params: BodyParams = { ...BODY_DEFAULTS, alpha: TIP_ANGLE, rest: REST_ANGLE };
const FRAME = 1000 / 60;

type Path = (t: number) => [number, number];

/** Feed a pointer path at 125 Hz and tick at 60 fps; return every reading. */
function runPointer(path: Path, durationMs: number, start = 0): PointerReading[] {
  const meter = createPointerMeter();
  const out: PointerReading[] = [];
  let nextTick = start;
  for (let t = start; t <= start + durationMs; t += 8) {
    const [x, y] = path(t);
    meter.push(x, y, t);
    while (nextTick <= t) {
      out.push(meter.tick(nextTick));
      nextTick += FRAME;
    }
  }
  return out;
}

/** Side-to-side shake; after `until` the pointer rests where it stopped. */
const shake =
  (amplitude: number, hz: number, until = Infinity): Path =>
  (t) => [700 + amplitude * Math.sin((2 * Math.PI * hz * Math.min(t, until)) / 1000), 420];

const smoothstep = (x: number) => {
  const c = Math.min(1, Math.max(0, x));
  return c * c * (3 - 2 * c);
};

describe("pointer meter", () => {
  it("reports a hard shake for vigorous side-to-side shaking", () => {
    const readings = runPointer(shake(160, 4.5), 1600);
    expect(readings.some((r) => r.impact > 0)).toBe(true);
    expect(readings.some((r) => r.hardShake)).toBe(true);
  });

  it("treats a short, moderate shake as an impact but not a knock-over", () => {
    const readings = runPointer(shake(80, 4, 650), 1600);
    expect(readings.some((r) => r.impact > 0)).toBe(true);
    expect(readings.some((r) => r.hardShake)).toBe(false);
  });

  it("ignores a small wiggle", () => {
    const readings = runPointer(shake(20, 3), 2000);
    expect(readings.some((r) => r.impact > 0 || r.hardShake)).toBe(false);
  });

  it("ignores a fast move across the screen", () => {
    const readings = runPointer((t) => [100 + 1200 * smoothstep(t / 250), 300], 1500);
    expect(readings.some((r) => r.impact > 0 || r.hardShake)).toBe(false);
    expect(readings.every((r) => r.shake === 0)).toBe(true);
    expect(readings[readings.length - 1].moving).toBe(false);
  });

  it("does not treat a pointer jump as a shake", () => {
    const meter = createPointerMeter();
    meter.push(100, 100, 0);
    meter.push(1300, 700, 1);
    const r = meter.tick(16);
    expect(r.shake).toBe(0);
    expect(r.speed).toBeLessThanOrEqual(12_000);
    expect(r.hardShake).toBe(false);
  });

  it("ramps the shake signal up while shaking", () => {
    const readings = runPointer(shake(160, 4.5), 1200);
    expect(readings[2].shake).toBe(0);
    expect(Math.max(...readings.map((r) => r.shake))).toBe(1);
  });

  it("ignores reading-style back and forth with pauses", () => {
    const leg = 700;
    const path: Path = (t) => {
      const k = Math.floor(t / leg);
      const local = (t % leg) / 400;
      const from = k % 2 === 0 ? 200 : 500;
      const to = k % 2 === 0 ? 500 : 200;
      return [from + (to - from) * smoothstep(local), 300 + 20 * k];
    };
    const readings = runPointer(path, 4200);
    expect(readings.some((r) => r.impact > 0 || r.hardShake)).toBe(false);
  });

  it("measures acceleration on the pointer-g scale", () => {
    const readings = runPointer(shake(160, 4.5), 1200);
    const peak = Math.max(...readings.map((r) => r.g));
    // 160 px at 4.5 Hz peaks near 128,000 px/s², about 2 pointer g.
    expect(peak).toBeGreaterThan(1);
    expect(peak).toBeLessThan((160 * (2 * Math.PI * 4.5) ** 2 * 1.5) / POINTER_G);
  });

  it("settles to not moving once samples stop", () => {
    const meter = createPointerMeter();
    meter.push(10, 10, 0);
    meter.push(40, 10, 16);
    expect(meter.tick(16).moving).toBe(true);
    expect(meter.tick(400).moving).toBe(false);
    expect(meter.tick(600).speed).toBeLessThan(1);
  });
});

function simulate(state: BodyState, ms: number, groundG: (t: number) => number = () => 0) {
  let s = state;
  let landed = false;
  let settled = false;
  let stood = false;
  let maxTilt = 0;
  for (let t = 0; t < ms; t += FRAME) {
    const step = stepBody(s, FRAME / 1000, groundG(t), params);
    s = step.state;
    landed ||= step.landed;
    settled ||= step.settled;
    stood ||= step.stood;
    maxTilt = Math.max(maxTilt, Math.abs(s.theta));
  }
  return { s, landed, settled, stood, maxTilt };
}

describe("body physics", () => {
  it("has sensible geometry", () => {
    expect(TIP_ANGLE).toBeGreaterThan(0.3);
    expect(TIP_ANGLE).toBeLessThan(0.6);
    expect(REST_ANGLE).toBeGreaterThan(1.45);
    expect(REST_ANGLE).toBeLessThanOrEqual(Math.PI / 2);
  });

  it("stays put when the shake is weaker than gravity", () => {
    const { s, maxTilt } = simulate(uprightBody(), 2000, (t) => 0.3 * Math.sin((2 * Math.PI * 4 * t) / 1000));
    expect(maxTilt).toBe(0);
    expect(s.phase).toBe("upright");
  });

  it("rocks under a strong shake but never tips from the shake alone", () => {
    const { s, maxTilt } = simulate(uprightBody(), 4000, (t) => 2.5 * Math.sin((2 * Math.PI * 4 * t) / 1000));
    expect(maxTilt).toBeGreaterThan(0.02);
    expect(maxTilt).toBeLessThanOrEqual(TIP_ANGLE * params.shakeLimit + 1e-9);
    expect(s.phase).toBe("upright");
  });

  it("settles back on both feet after rocking", () => {
    const rocked = simulate(uprightBody(), 800, (t) => (t < 300 ? 1.5 * Math.sin((2 * Math.PI * 4 * t) / 1000) : 0));
    const after = simulate(rocked.s, 3000);
    expect(Math.abs(after.s.theta)).toBeLessThan(0.01);
  });

  it("falls over, bounces and lies on its side when knocked", () => {
    const knocked = knockBody(uprightBody(), -1, params);
    expect(knocked.phase).toBe("tipping");
    const { s, landed, settled } = simulate(knocked, 1500);
    expect(landed).toBe(true);
    expect(settled).toBe(true);
    expect(s.phase).toBe("down");
    expect(s.theta).toBeCloseTo(-REST_ANGLE, 5);
  });

  it("gets back up", () => {
    const down = simulate(knockBody(uprightBody(), 1, params), 1500).s;
    const { s, stood } = simulate(riseBody(down), 2500);
    expect(stood).toBe(true);
    expect(s.phase).toBe("upright");
    expect(Math.abs(s.theta)).toBeLessThan(0.02);
  });
});

describe("fall detector", () => {
  const still = (t: number, tilt: number) => ({ t, impact: 0, moving: false, shaking: false, tilt });
  const moving = (t: number, tilt: number, shaking = false) => ({ t, impact: 0, moving: true, shaking, tilt });

  function run(inputs: Parameters<ReturnType<typeof createFallDetector>["step"]>[0][]) {
    const d = createFallDetector();
    const events: FallEvent[] = [];
    for (const i of inputs) events.push(...d.step(i));
    return { d, events, types: events.map((e) => e.type) };
  }

  it("confirms impact, then stillness, then an orientation change", () => {
    const inputs = [{ t: 0, impact: 2.4, moving: true, shaking: true, tilt: 10 }];
    for (let t = 100; t <= 1300; t += 50) inputs.push(still(t, 88));
    const { d, types } = run(inputs);
    expect(types).toEqual(["impact", "stillness", "orientation", "confirmed"]);
    expect(d.snapshot.stage).toBe("down");
    expect(d.snapshot.lastResult).toBe("confirmed");
  });

  it("rejects an ordinary knock: still afterwards, but upright", () => {
    const inputs = [{ t: 0, impact: 1.6, moving: true, shaking: true, tilt: 0 }];
    for (let t = 100; t <= 1300; t += 50) inputs.push(still(t, 4));
    const { d, events } = run(inputs);
    expect(events.at(-1)).toMatchObject({ type: "rejected", reason: "orientation" });
    expect(d.snapshot.stage).toBe("monitoring");
  });

  it("waits for a full second of stillness", () => {
    const inputs = [{ t: 0, impact: 2, moving: true, shaking: true, tilt: 0 }];
    for (let t = 100; t <= 900; t += 50) inputs.push(still(t, 88));
    const { types } = run(inputs);
    expect(types).toEqual(["impact"]);
  });

  it("gives up when the input keeps moving", () => {
    const inputs = [{ t: 0, impact: 2, moving: true, shaking: true, tilt: 0 }];
    for (let t = 100; t <= 4200; t += 50) inputs.push(moving(t, 3));
    const { events } = run(inputs);
    expect(events.at(-1)).toMatchObject({ type: "rejected", reason: "moving" });
  });

  it("clears after about two seconds of movement, and shaking does not count", () => {
    const inputs = [{ t: 0, impact: 2.4, moving: true, shaking: true, tilt: 10 }];
    for (let t = 100; t <= 1300; t += 50) inputs.push(still(t, 88));
    for (let t = 1350; t <= 3500; t += 50) inputs.push(moving(t, 88, true));
    const shaken = run(inputs);
    expect(shaken.types).not.toContain("cleared");

    for (let t = 3550; t <= 5700; t += 50) inputs.push(moving(t, 88));
    const moved = run(inputs);
    expect(moved.types.at(-1)).toBe("cleared");
    const cleared = moved.events.at(-1);
    expect(cleared && cleared.t - 3550).toBeGreaterThanOrEqual(1900);
  });

  it("ignores a new impact during the cooldown after getting up", () => {
    const inputs = [{ t: 0, impact: 2.4, moving: true, shaking: true, tilt: 10 }];
    for (let t = 100; t <= 1300; t += 50) inputs.push(still(t, 88));
    for (let t = 1350; t <= 3500; t += 50) inputs.push(moving(t, 88));
    inputs.push({ t: 3600, impact: 3, moving: true, shaking: true, tilt: 0 });
    const { types } = run(inputs);
    expect(types.filter((x) => x === "impact")).toHaveLength(1);
  });
});

describe("pointer to fall, end to end", () => {
  function scenario(path: Path, shakeMs: number, totalMs: number) {
    const meter = createPointerMeter();
    const detector = createFallDetector();
    let body = uprightBody();
    let gain = 0;
    const events: FallEvent[] = [];
    for (let t = 0; t <= totalMs; t += FRAME) {
      if (t <= shakeMs) {
        const [x, y] = path(t);
        meter.push(x, y, t);
      }
      const r = meter.tick(t);
      if (r.hardShake && body.phase === "upright") body = knockBody(body, -1, params);
      gain += (r.shake - gain) * (1 - Math.exp(-FRAME / 1000 / 0.15));
      body = stepBody(body, FRAME / 1000, (r.ax / POINTER_G) * gain, params).state;
      events.push(
        ...detector.step({
          t,
          impact: r.impact,
          moving: r.moving,
          shaking: r.shaking,
          tilt: (Math.abs(body.theta) * 180) / Math.PI,
        }),
      );
    }
    return { events, body, detector };
  }

  it("a hard shake knocks Chip over and the fall is confirmed after a second of stillness", () => {
    const { events, body } = scenario(shake(170, 5), 1500, 3500);
    expect(body.phase).toBe("down");
    const confirmed = events.find((e) => e.type === "confirmed");
    expect(confirmed).toBeDefined();
    expect(confirmed && confirmed.t).toBeGreaterThan(2400);
  });

  it("a moderate shake rocks Chip; the knock is rejected", () => {
    const { events, body } = scenario(shake(80, 4), 650, 3000);
    expect(body.phase).toBe("upright");
    expect(events.some((e) => e.type === "confirmed")).toBe(false);
    expect(events.find((e) => e.type === "rejected")).toMatchObject({ reason: "orientation" });
  });
});

describe("device motion", () => {
  it("maps orientation angles to an up vector", () => {
    const flat = upFromOrientation(0, 0);
    expect(flat[2]).toBeCloseTo(1);
    const upright = upFromOrientation(90, 0);
    expect(upright[1]).toBeCloseTo(1);
    expect(angleBetween(flat, upright)).toBeCloseTo(90, 3);
  });

  function drop(endBeta: number) {
    const meter = createDeviceMeter();
    const detector = createFallDetector({ impactG: 2.6 });
    const events: FallEvent[] = [];
    let t = 0;
    const step = (ax: number, ay: number, az: number, beta: number) => {
      meter.pushOrientation(beta, 0, t);
      meter.pushMotion(ax, ay, az, t);
      const r = meter.tick(t);
      events.push(...detector.step({ t, impact: r.impact, moving: r.moving, shaking: r.shaking, tilt: r.tilt }));
      t += 20;
    };
    // Held upright in a hand, then a hard knock, then lying still.
    for (let i = 0; i < 60; i++) step(0, 9.81, 0.2, 88);
    step(4, 30, 8, 60);
    step(-3, 12, 15, 30);
    const [ex, ey, ez] = endBeta > 45 ? [0, 9.81, 0.2] : [0, 0.1, 9.81];
    for (let i = 0; i < 70; i++) step(ex, ey, ez, endBeta);
    return events;
  }

  it("confirms a drop that ends lying flat", () => {
    const events = drop(1);
    expect(events.map((e) => e.type)).toEqual(["impact", "stillness", "orientation", "confirmed"]);
  });

  it("rejects a flick that ends in the same orientation", () => {
    const events = drop(87);
    expect(events.at(-1)).toMatchObject({ type: "rejected", reason: "orientation" });
  });
});
