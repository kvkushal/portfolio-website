"use client";

import { Html } from "@react-three/drei";
import { createPortal, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Raycaster, Vector3, type Camera, type Object3D } from "three";
import { useSite } from "@/lib/store";
import { SCREEN_SPECS, useAnchor, type ScreenName } from "./anchors";
import { SCREEN_DIM, SCREEN_DIM_DEFAULT } from "./config";
import { garageRoot, screenMaterials } from "./Garage";
import { sceneUniforms } from "./materials";
import { supportsElementTextures } from "./screens/elementTexture";
import { inView, makePose, readPose, screenSize, type ScreenPose } from "./screens/pose";
import { screenAwake } from "./screens/schedule";
import { TexturedScreen } from "./screens/TexturedScreen";
import { nextVisibility, type VisibilityState } from "./screens/visibility";

export interface ScreenMountProps {
  name: ScreenName;
  /**
   * The content. A function receives whether the screen is in use (seen by
   * the camera, or always for interactive screens) so it can pause animation.
   */
  children: ReactNode | ((active: boolean) => ReactNode);
  /** Let pointer and keyboard input reach the content (for example the HALO command center). */
  interactive?: boolean;
  /** Called once a textured screen has its first picture (used to prime monitors early). */
  onPicture?: (name: ScreenName) => void;
}

/**
 * Puts content on a SCREEN_* mesh, laid out at SCREEN_SPECS[name] design
 * pixels. Must be rendered inside the scene canvas.
 *
 * - Non-interactive screens in browsers with HTML-in-canvas (Chrome 158+)
 *   are drawn into the scene as textures (screens/TexturedScreen.tsx): lit,
 *   graded and occluded with the room.
 * - Interactive screens, and every screen elsewhere, are DOM placed over the
 *   mesh with drei Html in transform mode (DomScreen below).
 */
export function ScreenMount({ name, children, interactive = false, onPicture }: ScreenMountProps) {
  const node = useAnchor(name);
  const gl = useThree((s) => s.gl);
  const textured = useMemo(() => !interactive && supportsElementTextures(gl.getContext()), [gl, interactive]);
  const content = useMemo(() => (typeof children === "function" ? children : () => children), [children]);
  if (!node) return null;
  if (textured) return <TexturedScreen name={name} node={node} content={content} onPicture={onPicture} />;
  return <DomScreen name={name} node={node} interactive={interactive} content={content} />;
}

// Scratch objects for the occlusion test (frame callbacks never overlap).
const ray = new Raycaster();
// three-mesh-bvh (drei <Bvh>) stops at the first hit per mesh.
(ray as Raycaster & { firstHitOnly?: boolean }).firstHitOnly = true;
const sample = new Vector3();
const dir = new Vector3();

// Sample points on the screen (in its local units of half-size) for occlusion.
const SAMPLES: readonly [number, number][] = [
  [0, 0],
  [-0.8, -0.8],
  [0.8, -0.8],
  [-0.8, 0.8],
  [0.8, 0.8],
];

/** Two or more of the five sample points are behind room geometry. */
function occluded(pose: ScreenPose, size: { width: number; height: number }, camera: Camera): boolean {
  const room = garageRoot.current;
  if (!room) return false;
  ray.camera = camera;
  let blocked = 0;
  for (const [sx, sy] of SAMPLES) {
    sample.set((sx * size.width) / 2, (sy * size.height) / 2, 0.002).applyMatrix4(pose.matrix);
    dir.subVectors(sample, camera.position);
    const dist = dir.length();
    ray.set(camera.position, dir.normalize());
    ray.far = dist - 0.01;
    if (ray.intersectObject(room, true).length > 0 && ++blocked >= 2) return true;
  }
  return false;
}

function glass(name: ScreenName, height: number): CSSProperties {
  const dim = SCREEN_DIM[name] ?? SCREEN_DIM_DEFAULT;
  return {
    position: "absolute",
    inset: 0,
    pointerEvents: "none",
    background: `linear-gradient(118deg, rgba(220,232,255,0.055) 0%, rgba(220,232,255,0.018) 34%, rgba(220,232,255,0) 52%), rgba(2,4,8,${dim})`,
    boxShadow: `inset 0 0 ${Math.round(height * 0.09)}px rgba(0,0,0,0.42)`,
  };
}

const EASE = "cubic-bezier(0.16, 1, 0.3, 1)";
/** The glow goes down first, then the content fades, then the layer is dropped. */
const HIDE = `opacity 200ms ${EASE} 150ms, visibility 0s linear 350ms`;

/**
 * How a screen's content fades in over the dark panel (ms). The HALO command
 * center takes longer: it lights up as the packet arrives, and the packet's
 * last stretch stays visible through it. The panel's glow rises only once
 * the content is opaque.
 */
function showFade(name: ScreenName): { css: string; seconds: number } {
  if (name === "SCREEN_HALO") return { css: "opacity 700ms cubic-bezier(0.33, 0, 0.2, 1)", seconds: 0.72 };
  return { css: `opacity 240ms ${EASE}`, seconds: 0.26 };
}

interface DomState {
  frame: number;
  vis: VisibilityState;
  opacity: number;
  /** Scene time at which the glow should follow the content (or -1). */
  glowAt: number;
  active: boolean;
}

/**
 * DOM content over a screen mesh, with drei Html in transform mode. The DOM
 * hides when the screen faces away, leaves the frame or is blocked by
 * geometry; the test runs every six frames and the result is debounced
 * (screens/visibility.ts), so a screen does not blink when a ray grazes an
 * edge. The panel glow under the DOM is sequenced around the fades: it rises
 * only once the content is opaque and drops before the content fades, so a
 * lit panel never shows through half-transparent content as a white flash.
 * The camera rig runs before Html's own frame callback, so the CSS matrix is
 * always this frame's camera.
 */
function DomScreen({
  name,
  node,
  interactive,
  content,
}: {
  name: ScreenName;
  node: Object3D;
  interactive: boolean;
  content: (active: boolean) => ReactNode;
}) {
  const spec = SCREEN_SPECS[name];
  const camera = useThree((s) => s.camera);
  const wrapper = useRef<HTMLDivElement>(null);
  const size = useMemo(() => screenSize(node), [node]);
  const pose = useMemo(() => makePose(), []);
  const state = useRef<DomState>({ frame: 0, vis: { shown: false, against: 0 }, opacity: 0, glowAt: -1, active: interactive });
  // Interactive screens stay live while mounted (the HALO simulation keeps raising site alerts).
  const [active, setActive] = useState(interactive);

  useEffect(() => {
    const mat = screenMaterials.get(name);
    if (!mat) return;
    return () => {
      mat.userData.kvContentTarget = 0;
    };
  }, [name, node]);

  useFrame((frameState) => {
    const el = wrapper.current;
    if (!el) return;
    const st = state.current;
    const now = frameState.clock.elapsedTime;
    const mat = screenMaterials.get(name);
    if (st.glowAt >= 0 && now >= st.glowAt) {
      st.glowAt = -1;
      if (mat) mat.userData.kvContentTarget = st.opacity;
    }

    st.frame = (st.frame + 1) % 6;
    if (st.frame !== 0) return;
    readPose(node, pose);
    let visible = inView(pose, camera, st.vis.shown);
    if (visible) visible = !occluded(pose, size, camera);
    st.vis = nextVisibility(st.vis, visible);

    const { sceneMode, chapter, chapterProgress } = useSite.getState();
    const awake = screenAwake(name, sceneMode, chapter, chapterProgress);
    // Content wakes with the monitors after the boot sequence.
    const opacity = st.vis.shown && awake ? Math.round(sceneUniforms.kvWake.value * 20) / 20 : 0;
    if (opacity !== st.opacity) {
      if (opacity > st.opacity) {
        const fade = showFade(name);
        el.style.transition = fade.css;
        el.style.visibility = "visible";
        st.glowAt = now + fade.seconds;
      } else {
        el.style.transition = HIDE;
        el.style.visibility = opacity > 0 ? "visible" : "hidden";
        st.glowAt = -1;
        if (mat) mat.userData.kvContentTarget = opacity;
      }
      el.style.opacity = String(opacity);
      st.opacity = opacity;
    }

    const nextActive = interactive || st.vis.shown;
    if (nextActive !== st.active) {
      st.active = nextActive;
      setActive(nextActive);
    }
  });

  // drei Html (transform): one CSS pixel is distanceFactor / 400 scene units.
  const distanceFactor = (400 * size.width) / spec.width;
  // Undo the node's own scale (meshopt quantisation) so the DOM keeps true size.
  const inv: [number, number, number] = [1 / (node.scale.x || 1), 1 / (node.scale.y || 1), 1 / (node.scale.z || 1)];
  return createPortal(
    <Html
      transform
      distanceFactor={distanceFactor}
      scale={inv}
      position={[0, 0, 0.0015 * inv[2]]}
      pointerEvents={interactive ? "auto" : "none"}
      zIndexRange={[20, 0]}
    >
      <div
        ref={wrapper}
        data-screen={name}
        inert={!interactive}
        style={{
          position: "relative",
          width: spec.width,
          height: spec.height,
          overflow: "hidden",
          backfaceVisibility: "hidden",
          background: "#050607",
          opacity: 0,
          visibility: "hidden",
        }}
      >
        {content(active)}
        {/* Panel glass: a faint sheen and edge falloff, so the content sits in the room instead of on top of it. */}
        <div aria-hidden="true" style={glass(name, spec.height)} />
      </div>
    </Html>,
    node,
  );
}
