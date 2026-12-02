"use client";

import { useFrame, useThree } from "@react-three/fiber";
import {
  Bloom,
  BrightnessContrast,
  EffectComposer,
  N8AO,
  Noise,
  SMAA,
  ToneMapping,
  Vignette,
  wrapEffect,
} from "@react-three/postprocessing";
import { BlendFunction, ToneMappingMode } from "postprocessing";
import { useRef } from "react";
import { HalfFloatType } from "three";
import { useSite } from "@/lib/store";
import { cameraState } from "./CameraRig";
import { GatherDofEffect } from "./dof";
import { GradeEffect } from "./grade";
import type { Quality } from "./quality";

export type { Quality } from "./quality";

const Grade = wrapEffect(GradeEffect);
const Dof = wrapEffect(GatherDofEffect);

/**
 * Bloom threshold in scene-linear HDR (before exposure): emitters sit well
 * above it (battens ~65, LEDs 6 to 10, the HALO packet 5 to 6, screen glow
 * ~4), lit surfaces stay below it (the lamp pool on the mat peaks near 2).
 */
export const BLOOM_THRESHOLD = 2.6;

/** Depth of field blurs at this many texels per CSS pixel, whatever the canvas's pixel ratio. */
const DOF_TEXELS_PER_CSS_PX = 0.5;
/** Largest depth-of-field radius, as a share of the frame height. */
const DOF_RADIUS = 0.014;

/** Focus follows the rail's focus distance; the in-focus range grows with distance. */
function focus(effect: GatherDofEffect | null): void {
  if (!effect) return;
  const f = cameraState.focus;
  effect.focusDistance = f;
  effect.focusRange = Math.max(0.28, f * 0.5);
}

/**
 * Film-like finish: contact AO for the unbaked hardware, depth of field on
 * the shot's subject, bloom on HDR emitters (battens, LEDs, the packet, the
 * screens' glow), AgX tone mapping, a night grade (cool shadows, warm
 * highlights), light grain and vignette, SMAA. Only the top tier has AO;
 * the tiers below change resolution, not effects (quality.ts), so stepping
 * between them never recompiles a shader. SMAA stays on everywhere: without
 * it every bezel edge stair-steps.
 */
export function PostFX({ quality }: { quality: Quality }) {
  const dof = useRef<GatherDofEffect>(null);
  const reducedMotion = useSite((s) => s.reducedMotion);
  const dpr = useThree((s) => s.viewport.dpr);
  const dofScale = Math.min(0.5, DOF_TEXELS_PER_CSS_PX / Math.max(1, dpr));
  useFrame(() => focus(dof.current));
  const high = quality === "high";
  return (
    <>
      <EffectComposer multisampling={0} frameBufferType={HalfFloatType} enableNormalPass={false}>
        {high ? (
          <N8AO halfRes aoRadius={0.4} distanceFalloff={0.5} intensity={1.4} aoSamples={10} denoiseSamples={6} quality="medium" />
        ) : (
          <></>
        )}
        <Dof ref={dof} radius={DOF_RADIUS} resolutionScale={dofScale} />
        <Bloom
          mipmapBlur
          luminanceThreshold={BLOOM_THRESHOLD}
          luminanceSmoothing={1.6}
          intensity={0.72}
          radius={0.72}
          levels={7}
        />
        <ToneMapping mode={ToneMappingMode.AGX} />
        <Grade />
        <BrightnessContrast brightness={0.0} contrast={0.1} />
        {!reducedMotion ? <Noise premultiply blendFunction={BlendFunction.SOFT_LIGHT} opacity={0.085} /> : <></>}
        <Vignette offset={0.32} darkness={0.58} />
        <SMAA />
      </EffectComposer>
    </>
  );
}
