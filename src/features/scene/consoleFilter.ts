"use client";

import { getConsoleFunction, setConsoleFunction } from "three";

let installed = false;

/**
 * @react-three/fiber 9.8 still creates a THREE.Clock for its render loop, and
 * three 0.187 warns that Clock is deprecated. Drop exactly that message and
 * pass every other three.js log through unchanged.
 */
export function installThreeConsoleFilter(): void {
  if (installed || typeof window === "undefined") return;
  installed = true;
  const previous = getConsoleFunction();
  setConsoleFunction((type, message, ...params) => {
    if (type === "warn" && message.startsWith("THREE.Clock: This module has been deprecated")) return;
    if (previous) previous(type, message, ...params);
    else console[type](message, ...params);
  });
}
