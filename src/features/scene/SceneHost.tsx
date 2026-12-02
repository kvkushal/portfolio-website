"use client";

import { Bvh } from "@react-three/drei";
import { Canvas, createPortal, useThree } from "@react-three/fiber";
import { Component, Suspense, useEffect, useState, type ReactNode } from "react";
import { HalfFloatType, WebGLRenderTarget } from "three";
import { HaloRig } from "@/features/halo";
import { useSite } from "@/lib/store";
import { useAnchor } from "./anchors";
import { Atmosphere } from "./Atmosphere";
import { CameraRig } from "./CameraRig";
import { EXPOSURE } from "./config";
import { installThreeConsoleFilter } from "./consoleFilter";
import { FrameDriver } from "./FrameDriver";
import { Garage } from "./Garage";
import { PostFX } from "./PostFX";
import { DPR_CAP, pinnedQuality, type Quality } from "./quality";
import { SHOTS } from "./rail/shots";
import { ScreenLayer } from "./screens/ScreenLayer";

installThreeConsoleFilter();

/** Renders the HALO hardware in the anchor's local frame (origin on the mat, +Y up). */
function HaloMount() {
  const anchor = useAnchor("ANCHOR_HALO");
  if (!anchor) return null;
  return createPortal(<HaloRig />, anchor);
}

/** Keeps a failed asset load from taking the page down; the scene stays dark. */
class SceneBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** How long after the boot (or mount) the first compile pass runs, in ms. */
const SETTLE_MS = 1500;

/**
 * Compiles every material in the scene shortly after the boot, while the
 * visitor is still at the top, including materials of objects the camera
 * has not seen yet. three.js otherwise compiles a material the first frame
 * its object is drawn, and each compile blocks that frame for 4 to 5 ms
 * (measured: 22 programs in one 113 ms frame, mid-scroll). compile() only
 * issues the work, which the GPU process runs in parallel
 * (KHR_parallel_shader_compile); the first draw picks up the finished
 * program. The HALO rig loads on its own, so this runs again a few seconds
 * later; materials already compiled are skipped.
 *
 * Not compileAsync(): it polls every program until it reports ready, and a
 * material disposed in the meantime (Atmosphere rebuilds its dust when the
 * pixel ratio changes) leaves it polling a deleted program forever, with a
 * GL warning each time.
 */
function Precompile() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  useEffect(() => {
    let live = true;
    const target = new WebGLRenderTarget(1, 1, { type: HalfFloatType });
    const run = () => {
      if (!live) return;
      // Programs depend on the render target (tone mapping and output colour
      // space are off for targets), and the scene draws into PostFX's half-float
      // buffer, never to the screen; compile against the same kind of target.
      const previous = gl.getRenderTarget();
      gl.setRenderTarget(target);
      gl.compile(scene, camera);
      gl.setRenderTarget(previous);
    };
    // Not straight away: just after the first mount the boundary above can hide
    // and show its content once more, and a program compiled for a material
    // that is disposed before its first draw then trips GL warnings. Waiting
    // until the boot has played and the tree has settled avoids that window.
    let timers: number[] = [];
    const schedule = () => {
      timers = [window.setTimeout(run, SETTLE_MS), window.setTimeout(run, SETTLE_MS + 4000)];
    };
    const offBoot = useSite.getState().bootDone
      ? (schedule(), () => undefined)
      : useSite.subscribe((st, prev) => {
          if (st.bootDone && !prev.bootDone) schedule();
        });
    return () => {
      live = false;
      offBoot();
      timers.forEach((t) => window.clearTimeout(t));
      target.dispose();
    };
  }, [gl, scene, camera]);
  return null;
}

function usePageVisible(): boolean {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const update = () => setVisible(document.visibilityState === "visible");
    update();
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);
  return visible;
}

/**
 * Persistent full-viewport canvas behind the page content (full tier only).
 * Pages choose what it shows through useSite's sceneMode. It stops rendering
 * when the mode is "off" or the tab is hidden.
 *
 * Frames come from FrameDriver (one ticker for the page scroll and the
 * scene); quality tiers and the half-rate fallback come from its pacing
 * governor (quality.ts). `?quality=high|medium|low` pins a tier.
 */
export function SceneHost() {
  const mode = useSite((s) => s.sceneMode);
  const visible = usePageVisible();
  const [pinned] = useState(() => (typeof window === "undefined" ? null : pinnedQuality(window.location.search)));
  const [quality, setQuality] = useState<Quality>(pinned ?? "high");
  const active = mode !== "off" && visible;

  const hero = SHOTS.hero;
  return (
    <div
      className="pointer-events-none fixed inset-0 bg-night"
      style={{ zIndex: "var(--z-scene)", visibility: mode === "off" ? "hidden" : "visible" }}
    >
      <Canvas
        frameloop="never"
        dpr={[1, DPR_CAP[quality]]}
        gl={{ antialias: false, alpha: false, stencil: false, powerPreference: "high-performance" }}
        camera={{ fov: hero.fov, near: 0.05, far: 40, position: [...hero.position] }}
        onCreated={({ gl }) => {
          gl.domElement.setAttribute("aria-hidden", "true");
          gl.toneMappingExposure = EXPOSURE;
        }}
      >
        <FrameDriver active={active} tier={quality} pacing={pinned === null} onTier={setQuality} />
        <SceneBoundary>
          <Suspense fallback={null}>
            <Bvh firstHitOnly>
              <Garage />
            </Bvh>
            <Atmosphere />
            <HaloMount />
            <ScreenLayer />
            <Precompile />
          </Suspense>
        </SceneBoundary>
        <CameraRig />
        <PostFX quality={quality} />
      </Canvas>
    </div>
  );
}
