import { Color, type IUniform, type Material, type MeshStandardMaterial, type Texture } from "three";

/**
 * X-ray layer for the HALO boards, injected into the glTF materials with
 * onBeforeCompile so the normal PBR look is untouched outside the cursor
 * trail. Inside it:
 *   board  (perf boards, breadboard): the schematic texture glows on a dark
 *          base with faint scanlines
 *   ghost  (every component and wire): only silhouettes and every third
 *          scanline survive, so the schematic underneath shows through
 * Both draw a thin safety-orange rim where the trail ends.
 */

export interface XrayUniforms {
  uXrayMask: IUniform<Texture | null>;
  uXrayOn: IUniform<number>;
  uXrayTime: IUniform<number>;
  uXrayAspect: IUniform<number>;
  uXrayRim: IUniform<Color>;
}

export function createXrayUniforms(): XrayUniforms {
  return {
    uXrayMask: { value: null },
    uXrayOn: { value: 0 },
    uXrayTime: { value: 0 },
    uXrayAspect: { value: 1 },
    // #FF5A1F (signal), in linear space
    uXrayRim: { value: new Color("#ff5a1f") },
  };
}

const COMMON = /* glsl */ `
uniform sampler2D uXrayMask;
uniform float uXrayOn;
uniform float uXrayTime;
uniform float uXrayAspect;
uniform vec3 uXrayRim;
varying vec4 vXrayClip;
#ifdef HALO_XRAY_BOARD
uniform sampler2D uXraySchem;
varying vec2 vXrayUv;
#endif
float haloHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float haloNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(haloHash(i), haloHash(i + vec2(1.0, 0.0)), u.x), mix(haloHash(i + vec2(0.0, 1.0)), haloHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
`;

const VERT_HEAD = /* glsl */ `
varying vec4 vXrayClip;
#ifdef HALO_XRAY_BOARD
#ifndef USE_UV1
attribute vec2 uv1;
#endif
varying vec2 vXrayUv;
#endif
`;

const VERT_BODY = /* glsl */ `
vXrayClip = gl_Position;
#ifdef HALO_XRAY_BOARD
vXrayUv = uv1;
#endif
`;

const FRAG_BODY = /* glsl */ `
{
  vec2 xs = vXrayClip.xy / vXrayClip.w * 0.5 + 0.5;
  float xm = texture2D(uXrayMask, xs).r * uXrayOn;
  if (xm > 0.003) {
    float xn = haloNoise(xs * vec2(uXrayAspect, 1.0) * 9.0 + vec2(uXrayTime * 0.05, -uXrayTime * 0.03));
    float xt = xm + (xn - 0.5) * 0.16;
    float xin = smoothstep(0.3, 0.335, xt);
    float xw = max(fwidth(xt) * 1.6, 0.01);
    float xrim = 1.0 - smoothstep(0.0, xw, abs(xt - 0.3));
    float xscan = 0.82 + 0.18 * sin(gl_FragCoord.y * 1.9);
#ifdef HALO_XRAY_BOARD
    vec3 xsch = texture2D(uXraySchem, vXrayUv).rgb;
    vec3 xcol = vec3(0.006, 0.007, 0.009) + xsch * (1.8 * xscan);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, xcol, xin);
#else
    vec3 xv = normalize(vViewPosition);
    float xfres = 1.0 - abs(dot(normalize(normal), xv));
    float xedge = smoothstep(0.62, 0.97, xfres);
    float xline = step(0.66, fract(gl_FragCoord.y / 3.0));
    if (xin > 0.5) {
      float xkeep = max(xedge, xline * 0.25);
      if (xkeep < 0.08) discard;
      gl_FragColor.rgb = vec3(0.78, 0.8, 0.84) * (xedge * 1.2 + xline * 0.06);
    }
#endif
    gl_FragColor.rgb = mix(gl_FragColor.rgb, uXrayRim * 1.4, xrim * 0.9);
  }
}
`;

export type XrayKind = "board" | "ghost";

/** Patch a (cloned) glTF material in place. `schematic` is required for boards. */
export function applyXray(
  material: MeshStandardMaterial,
  shared: XrayUniforms,
  kind: XrayKind,
  schematic?: IUniform<Texture | null>,
): void {
  if (kind === "board") material.defines = { ...(material.defines ?? {}), HALO_XRAY_BOARD: "" };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared);
    if (kind === "board" && schematic) shader.uniforms.uXraySchem = schematic;
    shader.vertexShader = VERT_HEAD + shader.vertexShader.replace("#include <project_vertex>", `#include <project_vertex>\n${VERT_BODY}`);
    shader.fragmentShader =
      COMMON + shader.fragmentShader.replace("#include <opaque_fragment>", `#include <opaque_fragment>\n${FRAG_BODY}`);
  };
  material.customProgramCacheKey = () => `halo-xray-${kind}`;
  material.needsUpdate = true;
}

export function isStandardMaterial(m: Material): m is MeshStandardMaterial {
  return (m as MeshStandardMaterial).isMeshStandardMaterial === true;
}
