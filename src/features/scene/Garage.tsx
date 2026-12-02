"use client";

import { useFrame, useLoader, useThree } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useRef } from "react";
import {
  EquirectangularReflectionMapping,
  LinearMipmapLinearFilter,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  SRGBColorSpace,
  TextureLoader,
  type BufferAttribute,
  type Material,
  type Object3D,
  type Scene,
  type Texture,
} from "three";
import { EXRLoader } from "three/examples/jsm/loaders/EXRLoader.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { useSite } from "@/lib/store";
import { ANCHORS, SCREEN_SPECS, registerSceneNode, type SceneNodeName, type ScreenName } from "./anchors";
import { BOOT_DURATION, TUBE_COUNT, lampLevel, lightLevel, tubeLevel, wakeLevel } from "./boot";
import {
  ATLASES,
  BENCH_PROBE_URL,
  DEFAULT_LIGHTMAP_SCALE,
  ENV_URL,
  GARAGE_URL,
  LAMP_RADIANCE,
  LAMP_RGB,
  LIGHTMAP_DIR,
  PIT_BAR_RADIANCE,
  PIT_BAR_RGB,
  SCREEN_GLOW,
  STANDBY_LEVEL,
  TUBE_LEVELS,
  TUBE_OFF_RADIANCE,
  TUBE_RADIANCE,
  TUBE_RGB,
  type Atlas,
} from "./config";
import { extendGLTFLoader } from "./loaders";
import { makeBaked, makeEmitter, makeGlass, makeScreen, sceneUniforms, setEmitter, type ScreenMaterial } from "./materials";

const LIGHTMAP_URLS = ATLASES.map((a) => `${LIGHTMAP_DIR}lm_${a}.webp`);
const TUBE_ORDER = ["TUBE_A1", "TUBE_A2", "TUBE_A3", "TUBE_B1", "TUBE_B2", "TUBE_B3", "TUBE_PIT"];
const SCREEN_NAMES = Object.keys(SCREEN_SPECS) as ScreenName[];
const NODE_NAMES = new Set<string>([...ANCHORS, ...SCREEN_NAMES]);

function isAtlas(v: unknown): v is Atlas {
  return typeof v === "string" && (ATLASES as readonly string[]).includes(v);
}

function atlasOf(o: Object3D): Atlas | null {
  for (let p: Object3D | null = o; p; p = p.parent) {
    if (isAtlas(p.userData.lm)) return p.userData.lm;
  }
  return null;
}

function lightmapScales(extras: unknown): Record<Atlas, number> {
  const out = { ...DEFAULT_LIGHTMAP_SCALE };
  if (typeof extras !== "string") return out;
  try {
    const parsed: unknown = JSON.parse(extras);
    if (parsed && typeof parsed === "object") {
      for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
        const scale = v && typeof v === "object" ? (v as { scale?: unknown }).scale : undefined;
        if (isAtlas(k) && typeof scale === "number" && Number.isFinite(scale)) out[k] = scale;
      }
    }
  } catch {
    // Keep the defaults if the extras are malformed.
  }
  return out;
}

/** UVs in three.js convention ((0,0) bottom-left) so runtime textures with flipY work. */
function flipV(mesh: Mesh, done: Set<string>): void {
  const geo = mesh.geometry;
  if (done.has(geo.uuid)) return;
  done.add(geo.uuid);
  const uv = geo.getAttribute("uv") as BufferAttribute | undefined;
  if (!uv) return;
  for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
  uv.needsUpdate = true;
}

interface Prepared {
  root: Object3D;
  tubes: MeshBasicMaterial[];
  lamp: MeshBasicMaterial[];
  screens: Map<ScreenName, ScreenMaterial>;
  nodes: Map<SceneNodeName, Object3D>;
}

const preparedCache = new WeakMap<Object3D, Prepared>();

function prepare(root: Object3D, lightmaps: Texture[], envMap: Texture, maxAnisotropy: number): Prepared {
  const cached = preparedCache.get(root);
  if (cached) return cached;
  const result = prepareOnce(root, lightmaps, envMap, maxAnisotropy);
  preparedCache.set(root, result);
  return result;
}

function prepareOnce(root: Object3D, lightmaps: Texture[], envMap: Texture, maxAnisotropy: number): Prepared {
  envMap.mapping = EquirectangularReflectionMapping;
  const scales = lightmapScales(root.userData.lightmaps);
  const lmByAtlas = new Map<Atlas, Texture>();
  ATLASES.forEach((a, i) => {
    const t = lightmaps[i];
    t.channel = 1;
    t.flipY = false;
    t.colorSpace = SRGBColorSpace;
    t.minFilter = LinearMipmapLinearFilter;
    t.needsUpdate = true;
    lmByAtlas.set(a, t);
  });

  const cloned = new Map<string, Material>();
  // Night mode: lit battens glow at their dimmed level, unlit ones only catch the room's light.
  const tubes: MeshBasicMaterial[] = Array.from({ length: TUBE_COUNT }, (_, i) => {
    const level = TUBE_LEVELS[i] ?? 0;
    const bar = i === TUBE_COUNT - 1;
    if (level <= 0) return makeEmitter(TUBE_RGB, TUBE_OFF_RADIANCE);
    return makeEmitter(bar ? PIT_BAR_RGB : TUBE_RGB, (bar ? PIT_BAR_RADIANCE : TUBE_RADIANCE) * level);
  });
  const lamp: MeshBasicMaterial[] = [];
  const screens = new Map<ScreenName, ScreenMaterial>();
  const nodes = new Map<SceneNodeName, Object3D>();
  const flipped = new Set<string>();
  const glass = makeGlass(envMap);

  const noRaycast = () => undefined;
  root.traverse((o) => {
    if (NODE_NAMES.has(o.name)) nodes.set(o.name as SceneNodeName, o);
    if (!(o instanceof Mesh)) return;
    o.frustumCulled = true;
    const name = o.name;
    if (name.startsWith("SCREEN_") || name.startsWith("TUBE_") || name.startsWith("LED_")) {
      // Thin emitters and display planes never block a view.
      o.raycast = noRaycast;
    }
    const tubeIndex = TUBE_ORDER.indexOf(name);
    if (tubeIndex >= 0) {
      o.material = tubes[tubeIndex];
      return;
    }
    if (name.startsWith("SCREEN_") && name in SCREEN_SPECS) {
      const screen = name as ScreenName;
      flipV(o, flipped);
      const spec = SCREEN_SPECS[screen];
      const mat = makeScreen(SCREEN_NAMES.indexOf(screen) * 0.137, spec.width, spec.height, envMap, SCREEN_GLOW[screen]);
      o.material = mat;
      screens.set(screen, mat);
      return;
    }
    if (name === "Window_glass") {
      o.material = glass;
      return;
    }
    const src = o.material as Material;
    if (name.startsWith("LED_")) {
      // Standby LEDs, the console's LCD (backlight, lit and ghost segments), LED strips.
      const m = src as MeshStandardMaterial;
      const e = m.emissive ?? { r: 1, g: 1, b: 1 };
      // The monitors' bias strips glow softly and a little cool (lit edges from the bench side), under the bloom knee.
      const bias = name.startsWith("LED_bias");
      const gain = bias ? 0.16 : 1.6;
      const rgb: [number, number, number] = bias ? [e.r * 0.78, e.g * 0.9, e.b] : [e.r, e.g, e.b];
      o.material = makeEmitter(rgb, Math.max(0.05, (m.emissiveIntensity ?? 1) * gain));
      return;
    }
    if (src.name.endsWith("_light")) {
      // The task lamp's LED bulb.
      const m = makeEmitter(LAMP_RGB, LAMP_RADIANCE);
      lamp.push(m);
      o.material = m;
      return;
    }
    const atlas = atlasOf(o);
    if (!atlas || !(src instanceof MeshStandardMaterial)) return;
    const key = `${src.uuid}:${atlas}`;
    let mat = cloned.get(key) as MeshStandardMaterial | undefined;
    if (!mat) {
      mat = src.clone();
      for (const tex of [mat.map, mat.normalMap, mat.roughnessMap, mat.metalnessMap]) {
        if (tex) tex.anisotropy = Math.min(8, maxAnisotropy);
      }
      makeBaked(mat, lmByAtlas.get(atlas) ?? null, Math.PI * scales[atlas], envMap);
      cloned.set(key, mat);
    }
    o.material = mat;
  });

  return { root, tubes, lamp, screens, nodes };
}

/** Light unbaked objects (the HALO hardware) with the probe captured at the bench. */
function applyEnvironment(scene: Scene, probe: Texture): () => void {
  probe.mapping = EquirectangularReflectionMapping;
  scene.environment = probe;
  return () => {
    if (scene.environment === probe) scene.environment = null;
  };
}

/** Drive every emitter and shared uniform from the boot timeline. */
function applyLighting(p: Prepared, scene: Scene, start: number, now: number, dt: number, reducedMotion: boolean): void {
  // Screens covered by DOM content ease their glow in and out with it.
  const k = reducedMotion ? 1 : Math.min(1, dt * 10);
  for (const mat of p.screens.values()) {
    const u = mat.userData.kvContent;
    u.value += (mat.userData.kvContentTarget - u.value) * k;
  }
  const t = start < 0 ? 0 : now - start;
  const level = start < 0 ? STANDBY_LEVEL : Math.max(STANDBY_LEVEL, lightLevel(t, reducedMotion));
  sceneUniforms.kvLevel.value = level;
  sceneUniforms.kvWake.value = start < 0 ? 0 : wakeLevel(t, reducedMotion);
  if (!reducedMotion) sceneUniforms.kvTime.value = now;
  for (let i = 0; i < p.tubes.length; i++) {
    // Unlit battens follow the room's light; lit ones strike in the boot sequence.
    const lit = (TUBE_LEVELS[i] ?? 0) > 0;
    setEmitter(p.tubes[i], lit ? (start < 0 ? 0 : tubeLevel(i, t, reducedMotion)) : level);
  }
  const lamp = start < 0 ? 0 : lampLevel(t, reducedMotion);
  for (const m of p.lamp) setEmitter(m, lamp);
  scene.environmentIntensity = level;
}

/** The loaded garage, for raycasts that should only consider the room itself. */
export const garageRoot: { current: Object3D | null } = { current: null };

/** Screen materials by name, so ScreenMount can hide the idle signal under DOM content. */
export const screenMaterials = new Map<ScreenName, ScreenMaterial>();

/**
 * The night garage: loads garage.glb with its lightmaps and reflection
 * probes, registers every ANCHOR_* and SCREEN_* node, and runs the boot light
 * sequence from the store's bootDone flag.
 */
export function Garage() {
  const gltf = useLoader(GLTFLoader, GARAGE_URL, extendGLTFLoader);
  const lightmaps = useLoader(TextureLoader, LIGHTMAP_URLS);
  const [env, probe] = useLoader(EXRLoader, [ENV_URL, BENCH_PROBE_URL]);
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);

  const prepared = useMemo(
    () => prepare(gltf.scene, lightmaps, env, gl.capabilities.getMaxAnisotropy()),
    [gltf, lightmaps, env, gl],
  );

  useLayoutEffect(() => {
    for (const [name, node] of prepared.nodes) registerSceneNode(name, node);
    for (const [name, mat] of prepared.screens) screenMaterials.set(name, mat);
    const restore = applyEnvironment(scene, probe);
    garageRoot.current = prepared.root;
    return () => {
      if (garageRoot.current === prepared.root) garageRoot.current = null;
      for (const name of prepared.nodes.keys()) registerSceneNode(name, null);
      screenMaterials.clear();
      restore();
    };
  }, [prepared, scene, probe]);

  const boot = useRef({ start: -1, wasDone: false, first: true });

  useFrame((state, dt) => {
    const { bootDone, reducedMotion } = useSite.getState();
    const now = state.clock.elapsedTime;
    const b = boot.current;
    if (b.first) {
      // Arriving with boot already done (later visits): lights are simply on.
      b.first = false;
      if (bootDone) b.start = now - BOOT_DURATION * 4;
    }
    if (bootDone && !b.wasDone && b.start < 0) b.start = now;
    if (!bootDone) b.start = -1;
    b.wasDone = bootDone;

    applyLighting(prepared, state.scene, b.start, now, Math.min(dt, 0.1), reducedMotion);
  });

  return <primitive object={prepared.root} />;
}

