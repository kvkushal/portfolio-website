"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { startTransition, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { Object3D } from "three";
import { SCREEN_SPECS, type ScreenName } from "../anchors";
import { screenMaterials } from "../Garage";
import { drawableBox, onElementPaint, textureZoom } from "./elementTexture";
import { inView, makePose, readPose, screenSize } from "./pose";
import { TEXTURE_SCALE, TEXTURE_SCALE_DEFAULT, ensureSurface } from "./surfaces";
import { nextVisibility, type VisibilityState } from "./visibility";

export interface TexturedScreenProps {
  name: ScreenName;
  node: Object3D;
  /** The content, given whether the camera can see the screen (pause animation when it cannot). */
  content: (active: boolean) => ReactNode;
  /** Called once, after the first picture is on the screen. */
  onPicture?: (name: ScreenName) => void;
}

/** Match a host's zoom to the canvas pixel ratio. True when it had to change (a repaint follows). */
function rezoom(host: HTMLElement, scale: number, ratio: number): boolean {
  if (host.dataset.ratio === String(ratio)) return false;
  host.dataset.ratio = String(ratio);
  host.style.zoom = String(textureZoom(scale, ratio));
  return true;
}

/**
 * A non-interactive screen drawn into the scene (see elementTexture.ts).
 * The content renders in its own React root inside the canvas, at the
 * screen's design size; every new painting is copied onto the monitor's
 * surface. While the camera cannot see the monitor the content is told it
 * is inactive, so it stops animating and nothing repaints.
 */
export function TexturedScreen({ name, node, content, onPicture }: TexturedScreenProps) {
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera);
  const size = useMemo(() => screenSize(node), [node]);
  const [active, setActive] = useState(false);
  const pose = useMemo(() => makePose(), []);
  const vis = useRef<VisibilityState>({ shown: false, against: 0 });
  const frame = useRef(0);
  const root = useRef<Root | null>(null);
  // The root outlives a remount in the same tick (StrictMode runs effects twice in development).
  const kept = useRef<{ root: Root | null; timer: number }>({ root: null, timer: 0 });
  const reported = useRef(onPicture);
  useEffect(() => {
    reported.current = onPicture;
  }, [onPicture]);

  const scale = TEXTURE_SCALE[name] ?? TEXTURE_SCALE_DEFAULT;
  const [host] = useState(() => {
    const { width, height } = SCREEN_SPECS[name];
    const el = document.createElement("div");
    // Zoomed before its first paint, so the first painting already has its final size.
    el.style.zoom = String(textureZoom(scale, gl.getPixelRatio()));
    el.dataset.ratio = String(gl.getPixelRatio());
    el.setAttribute("drawable", "");
    el.setAttribute("aria-hidden", "true");
    el.inert = true;
    el.dataset.screenHost = name;
    Object.assign(el.style, {
      position: "absolute",
      left: "0",
      top: "0",
      width: `${width}px`,
      height: `${height}px`,
      overflow: "hidden",
      pointerEvents: "none",
      background: "#050607",
      contain: "strict",
    });
    return el;
  });

  // The canvas's children are drawn, never shown; the content gets its own root, as drei Html does.
  useLayoutEffect(() => {
    const box = drawableBox(gl.domElement);
    if (host.parentElement !== box) box.appendChild(host);
    const k = kept.current;
    window.clearTimeout(k.timer);
    k.root ??= createRoot(host);
    root.current = k.root;
    return () => {
      root.current = null;
      // Unmount outside this commit (React does not allow a nested synchronous unmount).
      k.timer = window.setTimeout(() => {
        k.root?.unmount();
        k.root = null;
        host.remove();
      }, 0);
    };
  }, [gl, host]);

  useLayoutEffect(() => {
    const r = root.current;
    if (!r) return;
    const tree = content(active);
    // A transition, so mounting a large screen yields to frames instead of blocking one.
    startTransition(() => r.render(tree));
  });

  useEffect(() => {
    const surface = ensureSurface(name, gl, node, size, host, screenMaterials.get(name)?.envMap ?? null);
    let told = false;
    return onElementPaint(gl.domElement, host, () => {
      // After a tier change the canvas has a new pixel ratio, but a small repaint
      // (a clock tick) still carries the old, larger painting. Re-zoom, which
      // repaints the whole screen at the new size, and copy that one instead.
      if (rezoom(host, scale, gl.getPixelRatio())) return;
      if (!surface.tex.upload()) return;
      surface.hasPicture = true;
      if (!told) {
        told = true;
        reported.current?.(name);
      }
    });
  }, [gl, node, size, host, name, scale]);

  useFrame(() => {
    frame.current = (frame.current + 1) % 6;
    if (frame.current !== 0) return;
    // A still screen repaints only when told to: catch a new pixel ratio here too.
    rezoom(host, scale, gl.getPixelRatio());
    const next = nextVisibility(vis.current, inView(readPose(node, pose), camera, vis.current.shown));
    if (next.shown !== vis.current.shown) setActive(next.shown);
    vis.current = next;
  });

  return null;
}
