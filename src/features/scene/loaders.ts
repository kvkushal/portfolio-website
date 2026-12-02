"use client";

import type { Loader } from "three";
import type { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";

/**
 * Decoders are bundled (meshopt ships its WebAssembly inline), so nothing is
 * fetched from a CDN. Pass this to useLoader(GLTFLoader, url, extendGLTFLoader)
 * for any GLB optimised by scripts/optimize-models.mjs.
 */
export function extendGLTFLoader(loader: Loader): void {
  (loader as GLTFLoader).setMeshoptDecoder(MeshoptDecoder);
}
