"use client";

import {
  Color,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  Vector2,
  type IUniform,
  type Object3D,
  type Texture,
  type WebGLRenderer,
} from "three";
import { SCREEN_SPECS, type ScreenName } from "../anchors";
import { makeBaked, sceneUniforms } from "../materials";
import { ElementTexture } from "./elementTexture";

/**
 * The picture on a monitor when its content is a texture (see
 * elementTexture.ts): a plane just in front of the SCREEN_* mesh with the
 * content as emitted light, under the same dark glass, box-projected room
 * reflections and boot dimming as the rest of the garage (makeBaked). A
 * surface outlives its DOM: when the camera moves on and the content
 * unmounts, the monitor keeps the last picture instead of dropping back to
 * the idle signal.
 */

/**
 * Brightness of white content in scene-linear HDR. Just under the bloom
 * threshold (2.6), so text stays crisp while the panel's light still carries
 * through bloom where content is brightest. The bench laptop shows a light
 * dashboard and the phone sits close to the lamp, so they are turned down,
 * as their owners would at night.
 */
export const CONTENT_LEVEL: Readonly<Partial<Record<ScreenName, number>>> = {
  SCREEN_LAPTOP: 0.9,
  SCREEN_PHONE: 1.45,
};
export const CONTENT_LEVEL_DEFAULT = 1.8;

/** Texels per design pixel (the phone is small and seen close, so it gets more). */
export const TEXTURE_SCALE: Readonly<Partial<Record<ScreenName, number>>> = { SCREEN_PHONE: 2 };
export const TEXTURE_SCALE_DEFAULT = 1;

/** In front of the screen mesh, in metres (clear of z-fighting at 8 m). */
const OFFSET = 0.0012;
/** First arrival: the picture locks in block by block over this many seconds. */
export const REVEAL_SECONDS = 0.42;

// Dark panel glass, as the idle screen material (materials.ts makeScreen).
const GLASS = new Color(0.004, 0.005, 0.006);

const PANEL = /* glsl */ `
uniform float kvReveal;
uniform float kvTime;
uniform vec2 kvCells;
float kvCellHash( vec2 p ) {
  return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 );
}
// A backlit panel's own light: a touch dimmer at its very edge and at steep
// viewing angles. On first arrival the picture locks in out of faint noise,
// block by block (the site's Signal language).
vec3 kvPanel( vec3 light, vec2 uv, vec3 n, vec3 v ) {
  vec2 e = min( uv, 1.0 - uv );
  float edge = mix( 0.78, 1.0, smoothstep( 0.0, 0.03, min( e.x, e.y ) ) );
  float facing = clamp( dot( n, v ), 0.0, 1.0 );
  float angle = mix( 0.6, 1.0, smoothstep( 0.08, 0.8, facing ) );
  vec3 lit = light * edge * angle;
  if ( kvReveal >= 1.0 ) return lit;
  vec2 cell = floor( uv * kvCells );
  float on = step( kvCellHash( cell ), kvReveal * 1.2 - 0.1 );
  float snow = kvCellHash( cell + floor( kvTime * 24.0 ) ) * 0.06 * ( 1.0 - kvReveal );
  return mix( vec3( snow ), lit, on );
}
`;

export interface Surface {
  name: ScreenName;
  node: Object3D;
  tex: ElementTexture;
  mesh: Mesh<PlaneGeometry, MeshStandardMaterial>;
  reveal: IUniform<number>;
  /** 0..1 progress of the first lock-in; 1 once it has played. */
  arrival: number;
  /** A picture has been copied in at least once. */
  hasPicture: boolean;
}

const surfaces = new Map<ScreenName, Surface>();

function contentMaterial(map: Texture, envMap: Texture | null, cells: Vector2): { material: MeshStandardMaterial; reveal: IUniform<number> } {
  const material = new MeshStandardMaterial({
    color: GLASS,
    roughness: 0.2,
    metalness: 0,
    emissive: new Color(1, 1, 1),
    emissiveMap: map,
    emissiveIntensity: 0,
  });
  // Box-projected reflections of the room, dimmed by the boot level, as the garage's own surfaces.
  makeBaked(material, null, 0, envMap);
  const room = material.onBeforeCompile;
  const reveal: IUniform<number> = { value: 0 };
  const cellsU: IUniform<Vector2> = { value: cells };
  material.onBeforeCompile = (shader, renderer) => {
    room.call(material, shader, renderer);
    shader.uniforms.kvReveal = reveal;
    shader.uniforms.kvTime = sceneUniforms.kvTime;
    shader.uniforms.kvCells = cellsU;
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${PANEL}`)
      .replace(
        "#include <emissivemap_fragment>",
        // The content is seen smaller than it is drawn; a small negative LOD bias keeps text crisp
        // (anisotropic filtering keeps it from shimmering at an angle).
        "totalEmissiveRadiance *= texture2D( emissiveMap, vEmissiveMapUv, -0.6 ).rgb;\n\ttotalEmissiveRadiance = kvPanel( totalEmissiveRadiance, vEmissiveMapUv, normal, normalize( vViewPosition ) );",
      );
  };
  material.customProgramCacheKey = () => "kv-screen-content";
  return { material, reveal };
}

/**
 * The surface for a screen, created on first use. `size` is the screen's
 * physical size in metres; `envMap` the room probe the idle screen uses.
 */
export function ensureSurface(
  name: ScreenName,
  renderer: WebGLRenderer,
  node: Object3D,
  size: { width: number; height: number },
  element: HTMLElement,
  envMap: Texture | null,
): Surface {
  const existing = surfaces.get(name);
  if (existing && existing.node === node) {
    existing.tex.element = element;
    return existing;
  }
  if (existing) disposeSurface(existing);

  const tex = new ElementTexture(renderer, element);
  const spec = SCREEN_SPECS[name];
  const cells = new Vector2(Math.max(4, Math.round(spec.width / 50)), Math.max(4, Math.round(spec.height / 50)));
  const { material, reveal } = contentMaterial(tex.texture, envMap, cells);
  const mesh = new Mesh(new PlaneGeometry(size.width, size.height), material);
  mesh.name = `${name}_content`;
  // Thin display planes never block a view (as the garage's SCREEN_* meshes).
  mesh.raycast = () => undefined;
  // Undo the node's own scale (meshopt quantisation) so the plane keeps true size.
  const sx = node.scale.x || 1;
  const sy = node.scale.y || 1;
  const sz = node.scale.z || 1;
  mesh.scale.set(1 / sx, 1 / sy, 1 / sz);
  mesh.position.set(0, 0, OFFSET / sz);
  mesh.visible = false;
  node.add(mesh);
  const surface: Surface = { name, node, tex, mesh, reveal, arrival: 0, hasPicture: false };
  surfaces.set(name, surface);
  return surface;
}

export function getSurface(name: ScreenName): Surface | undefined {
  return surfaces.get(name);
}

export function hasPicture(name: ScreenName): boolean {
  return surfaces.get(name)?.hasPicture ?? false;
}

export function forEachSurface(fn: (s: Surface) => void): void {
  for (const s of surfaces.values()) fn(s);
}

function disposeSurface(s: Surface): void {
  s.node.remove(s.mesh);
  s.mesh.geometry.dispose();
  s.mesh.material.dispose();
  s.tex.dispose();
  surfaces.delete(s.name);
}

/** Drop every surface (the scene is going away or the garage reloaded). */
export function disposeSurfaces(): void {
  for (const s of [...surfaces.values()]) disposeSurface(s);
}
