"use client";

import {
  Color,
  MeshBasicMaterial,
  MeshStandardMaterial,
  ShaderChunk,
  Vector2,
  Vector3,
  type IUniform,
  type Texture,
  type WebGLProgramParametersWithUniforms,
} from "three";
import { ENV_PROBE, ROOM_MAX, ROOM_MIN } from "./config";

/**
 * Uniforms shared by every garage material. Updated once per frame by the
 * Garage component; materials read them by reference, so nothing re-renders.
 */
export const sceneUniforms = {
  /** Baked lighting level: 0 before boot, 1 when the battens are on. */
  kvLevel: { value: 0 } as IUniform<number>,
  /** Seconds, frozen under reduced motion. */
  kvTime: { value: 0 } as IUniform<number>,
  /** Monitors' idle signal, 0..1 as they wake. */
  kvWake: { value: 0 } as IUniform<number>,
  /** Irradiance treated as "open floor"; darker texels occlude reflections. */
  kvOccRef: { value: 3.2 } as IUniform<number>,
  kvBoxMin: { value: new Vector3(...ROOM_MIN) } as IUniform<Vector3>,
  kvBoxMax: { value: new Vector3(...ROOM_MAX) } as IUniform<Vector3>,
  kvProbe: { value: new Vector3(...ENV_PROBE) } as IUniform<Vector3>,
};

const BOX_PROJECT = /* glsl */ `
uniform vec3 kvBoxMin;
uniform vec3 kvBoxMax;
uniform vec3 kvProbe;
uniform float kvLevel;
uniform float kvOccRef;
varying vec3 kvWorldPos;

// Parallax-correct a world-space reflection direction against the room box,
// so reflections of the battens and walls land where they are in the room.
vec3 kvBoxProject( vec3 dir ) {
  vec3 d = normalize( dir );
  vec3 p = clamp( kvWorldPos, kvBoxMin + 0.01, kvBoxMax - 0.01 );
  vec3 t = max( ( kvBoxMax - p ) / d, ( kvBoxMin - p ) / d );
  float dist = min( min( t.x, t.y ), t.z );
  return p + d * dist - kvProbe;
}
`;

const ENV_PARS = ShaderChunk.envmap_physical_pars_fragment.replace(
  "reflectVec = transformDirectionByInverseViewMatrix( reflectVec, viewMatrix );",
  "reflectVec = transformDirectionByInverseViewMatrix( reflectVec, viewMatrix );\n\t\t\treflectVec = kvBoxProject( reflectVec );",
);

// Replaces <lights_fragment_maps>: diffuse light comes only from the baked
// lightmap (scaled by the boot level); the environment adds specular only,
// dimmed where the lightmap says the surface is in shadow.
const BAKED_LIGHTS = /* glsl */ `
float kvLit = kvOccRef;
#if defined( RE_IndirectDiffuse ) && defined( USE_LIGHTMAP )
  vec4 lightMapTexel = texture2D( lightMap, vLightMapUv );
  vec3 lightMapIrradiance = lightMapTexel.rgb * lightMapIntensity;
  kvLit = dot( lightMapIrradiance, vec3( 0.2126, 0.7152, 0.0722 ) );
  irradiance += lightMapIrradiance * kvLevel;
#endif
#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
  float kvSpecOcc = clamp( sqrt( max( kvLit, 0.0 ) / kvOccRef ), 0.0, 1.0 );
  radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness ) * kvSpecOcc * kvLevel;
#endif
`;

function injectRoom(shader: WebGLProgramParametersWithUniforms): void {
  shader.uniforms.kvBoxMin = sceneUniforms.kvBoxMin;
  shader.uniforms.kvBoxMax = sceneUniforms.kvBoxMax;
  shader.uniforms.kvProbe = sceneUniforms.kvProbe;
  shader.uniforms.kvLevel = sceneUniforms.kvLevel;
  shader.uniforms.kvOccRef = sceneUniforms.kvOccRef;
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", "#include <common>\nvarying vec3 kvWorldPos;")
    .replace(
      "#include <worldpos_vertex>",
      "#include <worldpos_vertex>\n\tkvWorldPos = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;",
    );
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", `#include <common>\n${BOX_PROJECT}`)
    .replace("#include <envmap_physical_pars_fragment>", ENV_PARS)
    .replace("#include <lights_fragment_maps>", BAKED_LIGHTS);
}

/** Turn a glTF material into a baked garage surface. */
export function makeBaked(
  mat: MeshStandardMaterial,
  lightMap: Texture | null,
  intensity: number,
  envMap: Texture | null,
): MeshStandardMaterial {
  mat.lightMap = lightMap;
  mat.lightMapIntensity = intensity;
  mat.envMap = envMap;
  mat.envMapIntensity = 1;
  if (mat.aoMap) mat.aoMapIntensity = 0.55;
  mat.onBeforeCompile = injectRoom;
  mat.customProgramCacheKey = () => "kv-baked";
  mat.needsUpdate = true;
  return mat;
}

const IDLE = /* glsl */ `
uniform float kvTime;
uniform float kvWake;
uniform float kvSeed;
uniform float kvContent;
uniform vec2 kvRes;
uniform vec3 kvTint;

float kvHash( vec2 p ) {
  return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 );
}

// Standby picture: a dim field with a little slow search noise and a
// carrier trace whose frequency rises across the screen (a LoRa-style chirp)
// sweeping through every few seconds. No fine scanlines: at garage distances
// they alias into moire.
vec3 kvIdle( vec2 uv ) {
  float scan = 1.0;
  float n = kvHash( floor( uv * kvRes / 36.0 ) + floor( kvTime * 3.0 ) + kvSeed * 17.0 );
  float cycle = fract( kvTime / 7.5 + kvSeed );
  float head = cycle * 1.3 - 0.15;
  float trail = smoothstep( head - 0.35, head, uv.x ) * step( uv.x, head );
  float phase = 26.0 * uv.x * uv.x + kvSeed * 6.2832;
  float y = 0.5 + 0.055 * sin( phase * 6.2832 );
  float line = smoothstep( 0.0045, 0.0, abs( uv.y - y ) ) * trail;
  // A panel in standby: near black with a faint raster, not TV snow.
  vec3 field = kvTint * ( 0.008 * scan + 0.0018 * n );
  return ( field + kvTint * line * 0.2 ) * kvWake * ( 1.0 - kvContent );
}
`;

/** 1 inside the screen, 0 within 6% of any edge, feathered over 2% (UV units). */
const GLOW_INSET = /* glsl */ `
float kvGlowInset( vec2 uv ) {
  vec2 d = min( uv, 1.0 - uv );
  return smoothstep( 0.06, 0.08, d.x ) * smoothstep( 0.06, 0.08, d.y );
}
`;

export interface ScreenMaterial extends MeshStandardMaterial {
  userData: {
    /** 0..1: how far DOM content covers the screen (eased by Garage). */
    kvContent: IUniform<number>;
    /** Where kvContent is heading; ScreenMount sets it from the DOM opacity. */
    kvContentTarget: number;
  };
}

/**
 * Dark display glass with the idle signal as emission. While DOM content
 * covers the screen, the mesh under it glows at `glow` (scene-linear HDR,
 * roughly the content's average light), so bloom spills a faint halo past
 * its bezel the way a real panel does at night. The glow stays 6% inside
 * every edge (feathered over 2%): the DOM's anti-aliased edge never lines up
 * exactly with the mesh, and a bright edge would show through as a rim.
 */
export function makeScreen(
  seed: number,
  width: number,
  height: number,
  envMap: Texture | null,
  glow: readonly [number, number, number] = [0, 0, 0],
): ScreenMaterial {
  const mat = new MeshStandardMaterial({ color: new Color(0.004, 0.005, 0.006), roughness: 0.2, metalness: 0 }) as ScreenMaterial;
  mat.envMap = envMap;
  mat.defines = { USE_UV: "" };
  const content: IUniform<number> = { value: 0 };
  const seedU: IUniform<number> = { value: seed };
  const res: IUniform<Vector2> = { value: new Vector2(width, height) };
  const tint: IUniform<Color> = { value: new Color(0.62, 0.74, 0.92) };
  const glowU: IUniform<Color> = { value: new Color(glow[0], glow[1], glow[2]) };
  mat.userData = { kvContent: content, kvContentTarget: 0 };
  mat.onBeforeCompile = (shader) => {
    injectRoom(shader);
    shader.uniforms.kvTime = sceneUniforms.kvTime;
    shader.uniforms.kvWake = sceneUniforms.kvWake;
    shader.uniforms.kvSeed = seedU;
    shader.uniforms.kvContent = content;
    shader.uniforms.kvRes = res;
    shader.uniforms.kvTint = tint;
    shader.uniforms.kvGlow = glowU;
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nuniform vec3 kvGlow;\n${IDLE}\n${GLOW_INSET}`)
      .replace(
        "#include <emissivemap_fragment>",
        "#include <emissivemap_fragment>\n\ttotalEmissiveRadiance += kvIdle( vUv ) + kvGlow * ( kvContent * kvWake * kvGlowInset( vUv ) );",
      );
  };
  mat.customProgramCacheKey = () => "kv-screen";
  return mat;
}

/** Window glass: reflective, with a faint night sky behind it. */
export function makeGlass(envMap: Texture | null): MeshStandardMaterial {
  const mat = new MeshStandardMaterial({
    color: new Color(0.006, 0.008, 0.012),
    roughness: 0.04,
    metalness: 0,
    emissive: new Color(0.012, 0.022, 0.04),
  });
  mat.envMap = envMap;
  mat.onBeforeCompile = injectRoom;
  mat.customProgramCacheKey = () => "kv-glass";
  return mat;
}

/** Emissive-only surface (LED, diffuser, bulb) in scene-linear HDR. */
export function makeEmitter(rgb: readonly [number, number, number], radiance: number): MeshBasicMaterial {
  const m = new MeshBasicMaterial({ color: new Color(rgb[0] * radiance, rgb[1] * radiance, rgb[2] * radiance) });
  m.userData = { base: [rgb[0], rgb[1], rgb[2]], radiance };
  return m;
}

/** Set an emitter's output 0..1 without allocating. */
export function setEmitter(m: MeshBasicMaterial, level: number): void {
  const base = m.userData.base as [number, number, number];
  const r = (m.userData.radiance as number) * level;
  m.color.setRGB(base[0] * r, base[1] * r, base[2] * r);
}
