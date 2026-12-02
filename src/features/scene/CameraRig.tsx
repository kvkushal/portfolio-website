"use client";

import { useFrame } from "@react-three/fiber";
import { easing } from "maath";
import { useEffect } from "react";
import { PerspectiveCamera, Vector3 } from "three";
import type { ChapterId, ProjectSlug } from "@/content/types";
import { PROJECT_SLUGS } from "@/content/types";
import { useSite, type SceneMode } from "@/lib/store";
import { EXPOSURE } from "./config";
import { Rail, chapterIndex, railParam, stopIndex, type RailSample } from "./rail/path";

/** Live camera values for other render-loop code (depth of field, screens). */
export const cameraState = {
  /** Current focus distance in metres. */
  focus: 2,
  /** Current exposure offset in EV (see Shot.exposure). */
  exposure: 0,
  /** Rail position in stop units (see railParam). */
  rail: 0,
  /** The camera moved noticeably this frame (scrolling, flying, settling). */
  moving: false,
};

/** Camera speed below which it counts as still, in metres per second. */
const STILL_SPEED = 0.004;

const PARALLAX_X = 0.07;
const PARALLAX_Y = 0.04;
const SMOOTH = 0.42;

function modeParam(mode: SceneMode, chapter: ChapterId, progress: number): number {
  if (mode === "home") return railParam(chapterIndex(chapter), progress);
  if (mode === "lab") return stopIndex("halo");
  if (mode.startsWith("project:")) {
    const slug = mode.slice("project:".length);
    if ((PROJECT_SLUGS as readonly string[]).includes(slug)) return stopIndex(slug as ProjectSlug);
  }
  return stopIndex("hero");
}

// One rig per canvas: scratch state lives at module scope, outside React.
const rig = {
  rail: new Rail(),
  sample: { position: new Vector3(), target: new Vector3(), fov: 42, focus: 2, exposure: 0 } as RailSample,
  desired: new Vector3(),
  look: new Vector3(),
  before: new Vector3(),
  placed: false,
  pointer: { x: 0, y: 0, sx: 0, sy: 0 },
  right: new Vector3(),
  up: new Vector3(),
  fwd: new Vector3(),
};

function step(camera: PerspectiveCamera, rawDelta: number): void {
  const delta = Math.min(rawDelta, 0.1);
  const { sceneMode, chapter, chapterProgress, reducedMotion } = useSite.getState();
  let s = modeParam(sceneMode, chapter, chapterProgress);
  if (reducedMotion) s = Math.round(s);
  const sample = rig.rail.sample(s, rig.sample);
  cameraState.rail = s;
  rig.before.copy(camera.position);

  // Pointer parallax in the camera's own right/up directions.
  const p = rig.pointer;
  if (reducedMotion) {
    p.sx = 0;
    p.sy = 0;
  } else {
    p.sx += (p.x - p.sx) * Math.min(1, delta * 2.5);
    p.sy += (p.y - p.sy) * Math.min(1, delta * 2.5);
  }
  rig.fwd.subVectors(sample.target, sample.position).normalize();
  rig.right.crossVectors(rig.fwd, camera.up).normalize();
  rig.up.crossVectors(rig.right, rig.fwd).normalize();
  rig.desired.copy(sample.position).addScaledVector(rig.right, p.sx * PARALLAX_X).addScaledVector(rig.up, -p.sy * PARALLAX_Y);

  if (!rig.placed || reducedMotion) {
    // First frame or reduced motion: place the camera exactly (a cut).
    rig.placed = true;
    camera.position.copy(rig.desired);
    rig.look.copy(sample.target);
    camera.fov = sample.fov;
    cameraState.focus = sample.focus;
    cameraState.exposure = sample.exposure;
  } else {
    easing.damp3(camera.position, rig.desired, SMOOTH, delta);
    easing.damp3(rig.look, sample.target, SMOOTH, delta);
    easing.damp(camera, "fov", sample.fov, SMOOTH, delta);
    cameraState.focus += (sample.focus - cameraState.focus) * Math.min(1, delta * 4);
    cameraState.exposure += (sample.exposure - cameraState.exposure) * Math.min(1, delta * 3);
  }
  camera.lookAt(rig.look);
  camera.updateProjectionMatrix();
  // The world matrix too, so everything that runs after the rig this frame
  // (drei Html's CSS matrices, the screens' visibility tests) sees this pose.
  camera.updateMatrixWorld();
  cameraState.moving = delta > 0 && rig.before.distanceTo(camera.position) / delta > STILL_SPEED;
}

/**
 * Moves the camera along the shot rail. Reads chapter and chapterProgress
 * from the store every frame (no React re-renders), damps towards the sampled
 * shot, and adds a little pointer parallax. Under reduced motion it cuts
 * straight to the current chapter's shot.
 *
 * It runs first in every frame (priority -1): drei Html computes each DOM
 * screen's CSS matrix from the camera in its own frame callback, and a camera
 * that moved after that would leave the DOM a frame behind the 3D, swimming
 * against its bezel while the camera travels.
 */
export function CameraRig() {
  useEffect(() => {
    rig.placed = false;
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      rig.pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
      rig.pointer.y = (e.clientY / window.innerHeight) * 2 - 1;
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => window.removeEventListener("pointermove", onMove);
  }, []);

  useFrame((state, delta) => {
    if (state.camera instanceof PerspectiveCamera) step(state.camera, delta);
    // Tone mapping happens in PostFX (AgX), which reads the renderer's exposure.
    state.gl.toneMappingExposure = EXPOSURE * Math.pow(2, cameraState.exposure);
  }, -1);

  return null;
}
