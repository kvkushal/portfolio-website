"use client";

import { useGLTF } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { Suspense, useEffect, useMemo, useRef } from "react";
import { Box3, Group, Matrix4, Quaternion, Vector3, type Curve, type Object3D, type WebGLRenderer } from "three";
import { CHAPTER_IDS } from "@/content/types";
import { useAnchor } from "@/features/scene";
import { useSite } from "@/lib/store";
import { HaloOverlay, type RigRuntime } from "./HaloOverlay";
import { arc, cableThen, Chirp, landingArc, Pulse, Ripples, Trail } from "./journeyFx";
import { buildRigModel, HALO_MODEL_URL, type RigModel } from "./rigModel";
import { clamp01, haloFrame, HOPS, NODE_ORDER, smooth, WINDOWS, type HopName } from "./timeline";
import { XrayMask, type XrayPointer } from "./xrayMask";

/**
 * HALO hardware (arm strap, chest strap, LoRa gateway) on the garage bench.
 *
 * Renders inside the scene Canvas at ANCHOR_HALO (or the origin when the
 * garage has not registered it). Driven by the store: while the chapter is
 * "halo", chapterProgress runs the settle, explode, packet journey and the
 * hand-off to SCREEN_HALO (see timeline.ts). The cursor x-ray is on during
 * the chapter unless the user prefers reduced motion.
 */

export type HaloAnchorName = "ANCHOR_HALO" | "SCREEN_LAPTOP" | "SCREEN_HALO";

export interface HaloRigProps {
  /**
   * Override scene anchors (the dev preview passes its own). A key that is
   * present but null means "no anchor": the rig uses its fallback.
   */
  anchors?: Partial<Record<HaloAnchorName, Object3D | null>>;
  /** "auto" follows the chapter and reduced motion; "on" and "off" force it. */
  xray?: "auto" | "on" | "off";
  /** Synthetic pointer in canvas UV (origin bottom-left), for scripted captures. */
  pointer?: (elapsed: number) => { x: number; y: number } | null;
}

const HALO_INDEX = CHAPTER_IDS.indexOf("halo");
// Where the packet goes when the garage has not registered the laptop or the pit wall screen (rig-local metres).
const LAPTOP_FALLBACK = new Vector3(-0.62, 0.11, -0.1);
const SCREEN_FALLBACK = new Vector3(-0.12, 0.6, -0.95);

export function preloadHaloModel(): void {
  if (typeof window !== "undefined") useGLTF.preload(HALO_MODEL_URL, false, true);
}

export function HaloRig(props: HaloRigProps = {}) {
  return (
    <Suspense fallback={null}>
      <HaloRigModel {...props} />
    </Suspense>
  );
}

function useRigAnchor(name: HaloAnchorName, overrides: HaloRigProps["anchors"]): Object3D | null {
  const fromScene = useAnchor(name);
  if (overrides && name in overrides) return overrides[name] ?? null;
  return fromScene;
}

interface Journey {
  espnow: Trail;
  lora: Trail;
  chirp: Chirp;
  usb: Trail | null;
  handoff: Trail | null;
  pulse: Pulse;
  ripples: Ripples;
  curves: Record<HopName, Curve<Vector3> | null>;
  laptop: Vector3;
  screen: Vector3;
}

interface PointerState {
  x: number;
  y: number;
  inWindow: boolean;
}

/** Everything the per-frame step needs. Lives in a ref; React never reads it during render. */
interface StepContext {
  rig: RigModel;
  gl: WebGLRenderer;
  width: number;
  height: number;
  root: Group;
  fx: Group;
  mask: XrayMask;
  journey: Journey;
  pointer: PointerState;
  synthetic: HaloRigProps["pointer"];
  xray: NonNullable<HaloRigProps["xray"]>;
  anchors: { halo: Object3D | null; laptop: Object3D | null; screen: Object3D | null };
  runtime: { current: RigRuntime | null };
  s: { p: number; jp: number; jOpacity: number; xray: number; time: number };
  scratch: {
    m: Matrix4;
    inv: Matrix4;
    v: Vector3;
    w: Vector3;
    laptop: Vector3;
    screen: Vector3;
    normal: Vector3;
    q: Quaternion;
    box: Box3;
    ptr: XrayPointer;
  };
}

function createJourney(rig: RigModel): Journey {
  const p = rig.ports;
  const armAnt = p.PORT_ARM_ESPNOW ?? new Vector3(0.16, 0.007, 0.03);
  const chestAnt = p.PORT_CHEST_ESPNOW ?? new Vector3(-0.02, 0.007, 0.03);
  const whip = p.PORT_CHEST_LORA ?? new Vector3(0.06, 0.005, -0.03);
  const spring = p.PORT_GATEWAY_LORA ?? new Vector3(-0.17, 0.002, -0.08);
  const espCurve = arc(armAnt, chestAnt, 0.055);
  const loraCurve = arc(whip, spring, 0.085);
  return {
    espnow: new Trail(espCurve),
    lora: new Trail(loraCurve, 0.0008),
    chirp: new Chirp(loraCurve),
    usb: null,
    handoff: null,
    pulse: new Pulse(),
    ripples: new Ripples(),
    curves: { espnow: espCurve, lora: loraCurve, usb: null, handoff: null },
    laptop: new Vector3(Number.NaN, 0, 0),
    screen: new Vector3(Number.NaN, 0, 0),
  };
}

function disposeJourney(j: Journey, g: Group): void {
  g.remove(j.espnow.mesh, j.lora.mesh, j.chirp.mesh, j.pulse.group, j.ripples.group);
  if (j.usb) g.remove(j.usb.mesh);
  if (j.handoff) g.remove(j.handoff.mesh);
  j.espnow.dispose();
  j.lora.dispose();
  j.chirp.dispose();
  j.pulse.dispose();
  j.ripples.dispose();
  j.usb?.dispose();
  j.handoff?.dispose();
}

/** The USB and hand-off hops depend on where the garage put the laptop and the pit wall screen. */
function rebuildTail(j: Journey, rig: RigModel, g: Group, laptop: Vector3, screen: Vector3, normal: Vector3): void {
  if (j.usb) {
    g.remove(j.usb.mesh);
    j.usb.dispose();
  }
  if (j.handoff) {
    g.remove(j.handoff.mesh);
    j.handoff.dispose();
  }
  const cable = rig.usbPath.length > 1 ? rig.usbPath : [rig.ports.PORT_GATEWAY_USB ?? new Vector3(-0.2, 0.015, 0.03)];
  const usbCurve = cable.length > 1 ? cableThen(cable, laptop, 0.06) : arc(cable[0], laptop, 0.06);
  const handCurve = landingArc(laptop, screen, normal);
  j.usb = new Trail(usbCurve, 0.0011, 260);
  j.handoff = new Trail(handCurve, 0.0013, 220);
  j.curves.usb = usbCurve;
  j.curves.handoff = handCurve;
  g.add(j.usb.mesh, j.handoff.mesh);
  j.laptop.copy(laptop);
  j.screen.copy(screen);
}

/** The screen's facing direction (its local +Z) in rig-local coordinates. */
function localNormal(root: Group, obj: Object3D | null, q: Quaternion, inv: Matrix4, out: Vector3): Vector3 {
  if (!obj) return out.set(0, 0, 1);
  obj.getWorldQuaternion(q);
  out.set(0, 0, 1).applyQuaternion(q);
  return out.transformDirection(inv.copy(root.matrixWorld).invert());
}

/** Anchor or screen centre in rig-local coordinates. */
function localTarget(root: Group, obj: Object3D | null, fallback: Vector3, box: Box3, out: Vector3): Vector3 {
  if (!obj) return out.copy(fallback);
  box.setFromObject(obj);
  if (box.isEmpty()) obj.getWorldPosition(out);
  else box.getCenter(out);
  return root.worldToLocal(out);
}

function stepRig(c: StepContext, dt: number): void {
  const { rig, root: g, s, scratch: tmp, journey } = c;
  const st = useSite.getState();
  const reduced = st.reducedMotion;
  s.time += dt;

  // follow ANCHOR_HALO
  const anchor = c.anchors.halo;
  if (anchor) {
    anchor.updateWorldMatrix(true, false);
    tmp.m.copy(anchor.matrixWorld);
    if (g.parent) {
      g.parent.updateWorldMatrix(true, false);
      tmp.m.premultiply(tmp.inv.copy(g.parent.matrixWorld).invert());
    }
    g.matrix.copy(tmp.m);
  } else {
    g.matrix.identity();
  }
  g.matrixWorldNeedsUpdate = true;
  g.updateMatrixWorld(true);

  // progress: the chapter drives everything; other chapters rest the hardware
  const inHalo = st.chapter === "halo";
  const idx = CHAPTER_IDS.indexOf(st.chapter);
  // after the chapter the hardware rests settled, with nothing exploded
  const target = inHalo ? clamp01(st.chapterProgress) : idx > HALO_INDEX ? WINDOWS.settle[1] : 0;
  if (s.p < 0 || reduced) s.p = target;
  else s.p += (target - s.p) * (1 - Math.exp(-dt * 5.5));
  // the packet only moves while the chapter is on screen; leaving fades it instead of rewinding it
  if (inHalo) s.jp = s.p;
  s.jOpacity += ((inHalo ? 1 : 0) - s.jOpacity) * (1 - Math.exp(-dt * (reduced ? 30 : 4)));

  const f = haloFrame(s.p);
  const jf = haloFrame(s.jp);
  const motion = reduced ? 0 : 1;

  // settle and explode
  const settle = reduced ? 1 : f.settle;
  for (const key of NODE_ORDER) {
    const n = rig.nodes[key];
    n.object.position.lerpVectors(n.restPos, n.settledPos, settle);
    n.object.quaternion.slerpQuaternions(n.restQuat, n.settledQuat, settle);
  }
  for (const part of rig.parts) {
    const e = f.explode[part.node] * motion;
    const k = smooth(clamp01((e - 0.22 * part.delay) / 0.78));
    part.object.position.copy(part.rest).addScaledVector(part.explode, k);
  }

  // x-ray: only during the chapter and never under reduced motion
  const want = c.xray === "on" ? 1 : c.xray === "off" || reduced ? 0 : inHalo ? 1 : 0;
  s.xray += (want - s.xray) * (1 - Math.exp(-dt * 6));
  if (s.xray < 0.002) s.xray = 0;
  const ptr = tmp.ptr;
  const synthetic = c.synthetic?.(s.time);
  if (synthetic) {
    ptr.x = synthetic.x;
    ptr.y = synthetic.y;
    ptr.inside = true;
  } else {
    const rect = c.gl.domElement.getBoundingClientRect();
    ptr.x = (c.pointer.x - rect.left) / Math.max(1, rect.width);
    ptr.y = 1 - (c.pointer.y - rect.top) / Math.max(1, rect.height);
    ptr.inside = c.pointer.inWindow && ptr.x >= 0 && ptr.x <= 1 && ptr.y >= 0 && ptr.y <= 1;
  }
  const aspect = c.width / Math.max(1, c.height);
  c.mask.setAspect(aspect);
  if (s.xray > 0 || c.mask.energy > 0) c.mask.step(dt, ptr, s.xray);
  const u = rig.uniforms;
  u.uXrayMask.value = c.mask.texture;
  u.uXrayOn.value = c.mask.energy > 0 ? Math.max(s.xray, 0.0001) : 0;
  u.uXrayTime.value = s.time;
  u.uXrayAspect.value = aspect;

  // packet journey targets (the garage may register its screens after we mount)
  localTarget(g, c.anchors.laptop, LAPTOP_FALLBACK, tmp.box, tmp.laptop);
  localTarget(g, c.anchors.screen, SCREEN_FALLBACK, tmp.box, tmp.screen);
  if (!(journey.laptop.distanceTo(tmp.laptop) < 0.002) || !(journey.screen.distanceTo(tmp.screen) < 0.002)) {
    localNormal(g, c.anchors.screen, tmp.q, tmp.inv, tmp.normal);
    rebuildTail(journey, rig, c.fx, tmp.laptop, tmp.screen, tmp.normal);
  }

  const jo = s.jOpacity * jf.journey * jf.clear;
  const route = reduced ? 0.9 : 0.55;
  const tailOf = (h: HopName, next: HopName | null) => (jf.hop[h] < 1 ? 1 : next ? 1 - clamp01(jf.hop[next] * 2.5) : 1);
  const head = (h: HopName) => (reduced ? -1 : jf.hop[h]);
  journey.espnow.set(head("espnow"), jo, route * tailOf("espnow", "lora"));
  journey.lora.set(head("lora"), jo, route * 0.6 * tailOf("lora", "usb"));
  journey.usb?.set(head("usb"), jo, route * tailOf("usb", "handoff"));
  journey.handoff?.set(head("handoff"), jo, route);
  journey.chirp.set(reduced ? 0.74 : jf.hop.lora * 1.42, jo * (reduced ? 0.55 : 1), reduced ? 0 : s.time * 1.6);

  // one pulse rides whichever hop is active, then settles on the pit wall screen
  let pulseAt: Vector3 | null = null;
  let pulseScale = 1;
  let pulseOpacity = jo;
  for (const h of HOPS) {
    const t = jf.hop[h];
    if (t > 0 && t < 1) {
      const curve = journey.curves[h];
      if (curve) pulseAt = curve.getPointAt(t, tmp.v);
      break;
    }
  }
  if (!pulseAt && jf.hop.handoff >= 1 && journey.curves.handoff) {
    pulseAt = journey.curves.handoff.getPointAt(1, tmp.v);
    pulseScale = 2.2;
    pulseOpacity = jo * 0.85;
  }
  journey.pulse.set(reduced ? null : pulseAt, pulseOpacity, pulseScale);
  const esp = jf.hop.espnow;
  const lora = jf.hop.lora;
  if (!reduced && lora > 0 && lora < 0.4) journey.ripples.set(journey.curves.lora?.getPointAt(0, tmp.w) ?? null, lora / 0.4, jo);
  else if (!reduced && esp > 0 && esp < 0.4) journey.ripples.set(journey.curves.espnow?.getPointAt(0, tmp.w) ?? null, esp / 0.4, jo * 0.7);
  else journey.ripples.set(null, 0, 0);

  // values for the DOM overlay
  const rt = (c.runtime.current ??= {
    frame: f,
    callouts: { arm: 0, chest: 0, gateway: 0 },
    hopLabel: { espnow: 0, lora: 0, usb: 0, handoff: 0 },
    hopAnchors: { espnow: new Vector3(), lora: new Vector3(), usb: new Vector3(), handoff: new Vector3() },
    readoutAnchor: new Vector3(),
    readout: 0,
    readoutOpacity: 0,
  });
  rt.frame = f;
  for (const key of NODE_ORDER) rt.callouts[key] = f.callouts[key];
  for (const h of HOPS) {
    rt.hopLabel[h] = jf.hopLabel[h] * s.jOpacity * jf.clear;
    const curve = journey.curves[h];
    if (curve) g.localToWorld(curve.getPointAt(h === "handoff" ? 0.62 : 0.5, rt.hopAnchors[h]));
  }
  const loraCurve = journey.curves.lora;
  if (loraCurve) g.localToWorld(loraCurve.getPointAt(0.5, rt.readoutAnchor));
  rt.readout = reduced ? (jf.hop.lora > 0 ? 1 : 0) : jf.readout;
  rt.readoutOpacity = s.jOpacity * jf.clear * smooth(clamp01((s.jp - (WINDOWS.lora[0] + 0.01)) / 0.025));
}

function HaloRigModel({ anchors, xray = "auto", pointer }: HaloRigProps) {
  const gltf = useGLTF(HALO_MODEL_URL, false, true);
  const gl = useThree((st) => st.gl);
  const width = useThree((st) => st.size.width);
  const height = useThree((st) => st.size.height);
  const rig = useMemo<RigModel>(() => buildRigModel(gltf.scene), [gltf.scene]);
  const root = useRef<Group>(null);
  const fx = useRef<Group>(null);
  const runtime = useRef<RigRuntime | null>(null);
  const ctx = useRef<StepContext | null>(null);
  const pointerState = useRef<PointerState>({ x: -1, y: -1, inWindow: false });

  const haloAnchor = useRigAnchor("ANCHOR_HALO", anchors);
  const laptopAnchor = useRigAnchor("SCREEN_LAPTOP", anchors);
  const screenAnchor = useRigAnchor("SCREEN_HALO", anchors);

  useEffect(() => {
    rig.loadSchematics();
    return () => rig.dispose();
  }, [rig]);

  // pointer for the x-ray (the shared canvas may sit under DOM content, so listen on the window)
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      const p = pointerState.current;
      p.x = e.clientX;
      p.y = e.clientY;
      p.inWindow = true;
    };
    const onOut = (e: PointerEvent) => {
      if (!e.relatedTarget) pointerState.current.inWindow = false;
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerdown", onMove, { passive: true });
    document.addEventListener("pointerout", onOut);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerdown", onMove);
      document.removeEventListener("pointerout", onOut);
    };
  }, []);

  // GPU resources: x-ray trail and packet journey
  useEffect(() => {
    const r = root.current;
    const g = fx.current;
    if (!r || !g) return;
    const mask = new XrayMask(gl);
    const journey = createJourney(rig);
    g.add(journey.espnow.mesh, journey.lora.mesh, journey.chirp.mesh, journey.pulse.group, journey.ripples.group);
    ctx.current = {
      rig,
      gl,
      width: 1,
      height: 1,
      root: r,
      fx: g,
      mask,
      journey,
      pointer: pointerState.current,
      synthetic: undefined,
      xray: "auto",
      anchors: { halo: null, laptop: null, screen: null },
      runtime,
      s: { p: -1, jp: 0, jOpacity: 0, xray: 0, time: 0 },
      scratch: {
        m: new Matrix4(),
        inv: new Matrix4(),
        v: new Vector3(),
        w: new Vector3(),
        laptop: new Vector3(),
        screen: new Vector3(),
        normal: new Vector3(0, 0, 1),
        q: new Quaternion(),
        box: new Box3(),
        ptr: { x: 0, y: 0, inside: false },
      },
    };
    return () => {
      ctx.current = null;
      disposeJourney(journey, g);
      mask.dispose();
    };
  }, [gl, rig]);

  // latest props for the frame loop
  useEffect(() => {
    const c = ctx.current;
    if (!c) return;
    c.width = width;
    c.height = height;
    c.synthetic = pointer;
    c.xray = xray;
    c.anchors.halo = haloAnchor;
    c.anchors.laptop = laptopAnchor;
    c.anchors.screen = screenAnchor;
  });

  useFrame((_, dt) => {
    const c = ctx.current;
    if (c) stepRig(c, dt);
  }, -2);

  return (
    <group ref={root} matrixAutoUpdate={false}>
      <primitive object={rig.scene} />
      <group ref={fx} />
      <HaloOverlay rig={rig} runtime={runtime} />
    </group>
  );
}
