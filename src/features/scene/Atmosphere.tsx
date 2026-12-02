"use client";

import { useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import {
  AdditiveBlending,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  ConeGeometry,
  DoubleSide,
  FogExp2,
  Matrix3,
  Matrix4,
  Mesh,
  Points,
  ShaderMaterial,
  Sphere,
  Vector3,
  type IUniform,
  type Scene,
} from "three";
import { sceneUniforms } from "./materials";

/**
 * Air in the garage: light you can see in the task lamp's cone, under the two
 * lit battens and in the moonlight coming through the clerestory windows,
 * plus a few slow dust motes that only show where light falls, and a faint
 * distance haze. Each volume is a convex mesh drawn additively; its shader
 * marches the view ray through the volume's analytic density (6 samples), so
 * there is no extra render pass. Positions match blender/lib/lighting.py.
 */

/** Task lamp spot (lighting.py L_task_lamp): apex at the bulb, axis towards the mat. */
const LAMP = {
  apex: new Vector3(0.494, 1.506, -4.787),
  axis: new Vector3(-0.655, -0.705, 0.273).normalize(),
  halfAngle: (31 * Math.PI) / 180,
  length: 0.95,
  floor: 0.925, // the mat: no air below it
  color: new Color(1.0, 0.58, 0.3),
  strength: 0.5,
};

/** The two lit LED battens (TUBE_A2, TUBE_B2), from the diffuser down. */
const BATTENS = [
  { centre: new Vector3(0, 3.64, -3.5), strength: 0.034 },
  { centre: new Vector3(0, 3.64, 0.35), strength: 0.04 },
];
// 1.8 m deep, so the cameras at desk and bench height (up to 1.75 m) stay under the beams instead of inside them.
const BATTEN_SIZE = new Vector3(1.9, 1.8, 0.9);

/** Moonlight through the two clerestory windows on the right wall. */
const MOON_DIR = new Vector3(-0.72, -0.62, -0.31).normalize();
const WINDOWS = [
  { z0: -4.45, z1: -2.15 },
  { z0: -0.85, z1: 1.45 },
];
const WINDOW_Y = [2.75, 3.6] as const;
const MOON = { color: new Color(0.55, 0.68, 1.0), strength: 0.03, length: 5.9 };

const VOLUME_VERT = /* glsl */ `
varying vec3 vWorld;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

// Shared: hash noise for a slow, soft breakup of the air.
const NOISE = /* glsl */ `
float kvH(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
float kvNoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = mix(mix(kvH(i), kvH(i + vec3(1, 0, 0)), f.x), mix(kvH(i + vec3(0, 1, 0)), kvH(i + vec3(1, 1, 0)), f.x), f.y);
  float b = mix(mix(kvH(i + vec3(0, 0, 1)), kvH(i + vec3(1, 0, 1)), f.x), mix(kvH(i + vec3(0, 1, 1)), kvH(i + vec3(1, 1, 1)), f.x), f.y);
  return mix(a, b, f.z);
}`;

// The view ray from the camera (or from where it enters the mesh) through the
// volume: front faces start at the surface, back faces only draw when the
// camera is inside (so nothing is counted twice).
const MARCH = /* glsl */ `
uniform vec3 uColor;
uniform float uStrength;
uniform float uLevel;
uniform float uTime;
uniform float uSpan;
uniform float uInside;
varying vec3 vWorld;
${NOISE}
float density(vec3 p);
vec2 bounds(vec3 ro, vec3 rd, float span);
void main() {
  vec3 dir = normalize(vWorld - cameraPosition);
  vec3 start = vWorld;
  float span = uSpan;
  if (!gl_FrontFacing) {
    if (uInside < 0.5) discard;
    start = cameraPosition;
    span = min(span, length(vWorld - cameraPosition));
  }
  vec2 tb = bounds(start, dir, span);
  if (tb.y - tb.x < 1e-3) discard;
  float stepLen = (tb.y - tb.x) / 6.0;
  float jitter = kvH(vec3(gl_FragCoord.xy, fract(uTime)));
  float sum = 0.0;
  for (int i = 0; i < 6; i++) {
    sum += density(start + dir * (tb.x + stepLen * (float(i) + jitter)));
  }
  // One noise lookup per pixel (at the middle of the segment) breaks the air up softly.
  vec3 mid = start + dir * (0.5 * (tb.x + tb.y));
  float n = kvNoise(mid * 3.1 + vec3(0.0, uTime * 0.05, uTime * 0.03));
  gl_FragColor = vec4(uColor * sum * stepLen * (0.7 + 0.6 * n) * uStrength * uLevel, 1.0);
}`;

const CONE_DENSITY = /* glsl */ `
uniform vec3 uApex;
uniform vec3 uAxis;
uniform float uCosOuter;
uniform float uLength;
uniform float uFloor;
float density(vec3 p) {
  vec3 d = p - uApex;
  float t = dot(d, uAxis);
  if (t <= 0.0 || t > uLength || p.y < uFloor) return 0.0;
  float c = t / max(length(d), 1e-4);
  float edge = smoothstep(uCosOuter, mix(uCosOuter, 1.0, 0.55), c);
  float fall = 1.0 / (0.25 + 3.0 * t * t);
  float base = smoothstep(uFloor, uFloor + 0.06, p.y);
  return edge * fall * base;
}
vec2 bounds(vec3 ro, vec3 rd, float span) { return vec2(0.0, span); }`;

// Parallelepiped volume: origin O, edges U (across), V (height), W (light direction).
const SLAB_DENSITY = /* glsl */ `
uniform mat3 uToLocal;
uniform vec3 uOrigin;
uniform float uFade;
float density(vec3 p) {
  vec3 l = uToLocal * (p - uOrigin);
  if (any(lessThan(l, vec3(0.0))) || any(greaterThan(l, vec3(1.0)))) return 0.0;
  float soft = smoothstep(0.0, 0.12, l.x) * smoothstep(1.0, 0.88, l.x) * smoothstep(0.0, 0.12, l.y) * smoothstep(1.0, 0.88, l.y);
  float along = exp(-l.z * uFade) * smoothstep(0.0, 0.05, l.z) * smoothstep(1.0, 0.75, l.z);
  float floorFade = smoothstep(0.0, 0.35, p.y);
  return soft * along * floorFade;
}
// Exact entry and exit through the parallelepiped (slab test in its local space).
vec2 bounds(vec3 ro, vec3 rd, float span) {
  vec3 lo = uToLocal * (ro - uOrigin);
  vec3 ld = uToLocal * rd;
  vec3 inv = 1.0 / (ld + sign(ld) * 1e-6 + vec3(equal(ld, vec3(0.0))) * 1e-6);
  vec3 t0 = (vec3(0.0) - lo) * inv;
  vec3 t1 = (vec3(1.0) - lo) * inv;
  vec3 tn = min(t0, t1);
  vec3 tf = max(t0, t1);
  float a = max(max(tn.x, tn.y), max(tn.z, 0.0));
  float b = min(min(tf.x, tf.y), min(tf.z, span));
  return vec2(a, b);
}`;

interface VolumeUniforms {
  [key: string]: IUniform<unknown>;
}

function volumeMaterial(densityGlsl: string, uniforms: VolumeUniforms, color: Color, strength: number, span: number): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: VOLUME_VERT,
    fragmentShader: densityGlsl + MARCH,
    uniforms: {
      ...uniforms,
      uColor: { value: color },
      uStrength: { value: strength },
      uLevel: sceneUniforms.kvLevel,
      uTime: sceneUniforms.kvTime,
      uSpan: { value: span },
      uInside: { value: 0 },
    },
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: AdditiveBlending,
    side: DoubleSide,
    toneMapped: true,
    fog: false,
  });
}

/** A parallelepiped mesh (unit cube mapped onto O + aU + bV + cW) and its density shader. */
function slab(origin: Vector3, u: Vector3, v: Vector3, w: Vector3, color: Color, strength: number, fade: number): Mesh {
  const geo = new BoxGeometry(1, 1, 1);
  geo.translate(0.5, 0.5, 0.5);
  geo.applyMatrix4(new Matrix4().makeBasis(u, v, w).setPosition(origin));
  const toLocal4 = new Matrix4().makeBasis(u, v, w).invert();
  const mat = volumeMaterial(
    SLAB_DENSITY,
    {
      uToLocal: { value: new Matrix3().setFromMatrix4(toLocal4) },
      uOrigin: { value: origin },
      uFade: { value: fade },
    },
    color,
    strength,
    u.length() + v.length() + w.length(),
  );
  const mesh = new Mesh(geo, mat);
  mesh.renderOrder = 20;
  mesh.userData.kvVolume = { origin, toLocal: toLocal4 };
  return mesh;
}

function lampCone(): Mesh {
  const r = Math.tan(LAMP.halfAngle) * LAMP.length;
  const geo = new ConeGeometry(r * 1.05, LAMP.length, 32, 1, false);
  // ConeGeometry has its apex at +h/2 on +Y: move the apex to the origin and open the cone along +Y.
  geo.translate(0, -LAMP.length / 2, 0);
  geo.rotateX(Math.PI);
  const mesh = new Mesh(
    geo,
    volumeMaterial(
      CONE_DENSITY,
      {
        uApex: { value: LAMP.apex },
        uAxis: { value: LAMP.axis },
        uCosOuter: { value: Math.cos(LAMP.halfAngle) },
        uLength: { value: LAMP.length },
        uFloor: { value: LAMP.floor },
      },
      LAMP.color,
      LAMP.strength,
      LAMP.length * 1.4,
    ),
  );
  // Orient the cone's +Y axis along the lamp axis, apex at the bulb.
  mesh.position.copy(LAMP.apex);
  mesh.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), LAMP.axis);
  mesh.renderOrder = 20;
  return mesh;
}

/** Inside test for a volume, so back faces draw when the camera is in the air it fills. */
function cameraInside(mesh: Mesh, cam: Vector3, tmp: Vector3): boolean {
  const vol = mesh.userData.kvVolume as { origin: Vector3; toLocal: Matrix4 } | undefined;
  if (vol) {
    tmp.copy(cam).sub(vol.origin).applyMatrix4(vol.toLocal);
    return tmp.x >= 0 && tmp.x <= 1 && tmp.y >= 0 && tmp.y <= 1 && tmp.z >= 0 && tmp.z <= 1;
  }
  tmp.copy(cam).sub(LAMP.apex);
  const t = tmp.dot(LAMP.axis);
  return t > 0 && t < LAMP.length && t / Math.max(tmp.length(), 1e-4) > Math.cos(LAMP.halfAngle);
}

const DUST_VERT = /* glsl */ `
attribute vec3 aSeed;
uniform float uTime;
uniform vec3 uBoxMin;
uniform vec3 uBoxSize;
uniform vec3 uApex;
uniform vec3 uAxis;
uniform float uCosOuter;
uniform float uLength;
uniform float uPixel;
varying float vLight;
varying vec3 vTint;
void main() {
  // Slow drift: a lazy rise with a little sideways wander, wrapped in the box.
  vec3 drift = vec3(sin(uTime * 0.11 + aSeed.x * 6.28) * 0.06, uTime * 0.012, cos(uTime * 0.09 + aSeed.y * 6.28) * 0.06);
  vec3 p = uBoxMin + mod(position * uBoxSize + drift, uBoxSize);
  vec3 d = p - uApex;
  float t = dot(d, uAxis);
  float c = t / max(length(d), 1e-4);
  float lamp = step(0.0, t) * step(t, uLength) * smoothstep(uCosOuter, mix(uCosOuter, 1.0, 0.5), c) / (0.3 + 4.0 * t * t);
  vLight = lamp * (0.4 + 0.6 * fract(aSeed.z * 13.7));
  vTint = vec3(1.0, 0.66, 0.4);
  vec4 mv = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uPixel * (0.6 + aSeed.z) / max(-mv.z, 0.05);
}`;

const DUST_FRAG = /* glsl */ `
uniform float uLevel;
varying float vLight;
varying vec3 vTint;
void main() {
  if (vLight < 0.01) discard;
  vec2 q = gl_PointCoord - 0.5;
  float a = smoothstep(0.5, 0.0, length(q));
  gl_FragColor = vec4(vTint * vLight * a * 1.6 * uLevel, 1.0);
}`;

function dustMotes(count: number, pixelRatio: number): Points {
  const geo = new BufferGeometry();
  const pos = new Float32Array(count * 3);
  const seed = new Float32Array(count * 3);
  let s = 7;
  const rand = () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
  for (let i = 0; i < count; i++) {
    pos.set([rand(), rand(), rand()], i * 3);
    seed.set([rand(), rand(), rand()], i * 3);
  }
  geo.setAttribute("position", new BufferAttribute(pos, 3));
  geo.setAttribute("aSeed", new BufferAttribute(seed, 3));
  const boxMin = new Vector3(-0.35, 0.93, -5.0);
  const boxSize = new Vector3(1.0, 0.62, 0.8);
  // Positions are 0..1 in the box; the shader places them, so give culling the box itself.
  geo.boundingSphere = new Sphere(boxMin.clone().addScaledVector(boxSize, 0.5), boxSize.length());
  const mat = new ShaderMaterial({
    vertexShader: DUST_VERT,
    fragmentShader: DUST_FRAG,
    uniforms: {
      uTime: sceneUniforms.kvTime,
      uLevel: sceneUniforms.kvLevel,
      uBoxMin: { value: boxMin },
      uBoxSize: { value: boxSize },
      uApex: { value: LAMP.apex },
      uAxis: { value: LAMP.axis },
      uCosOuter: { value: Math.cos(LAMP.halfAngle) },
      uLength: { value: LAMP.length },
      uPixel: { value: 2.2 * pixelRatio },
    },
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    toneMapped: true,
    fog: false,
  });
  const pts = new Points(geo, mat);
  pts.renderOrder = 21;
  return pts;
}

/** Back faces draw only while the camera is inside a volume (checked per draw, with the rendering camera). */
function watchInside(mesh: Mesh): Mesh {
  const tmp = new Vector3();
  const mat = mesh.material as ShaderMaterial;
  mesh.onBeforeRender = (_renderer, _scene, cam) => {
    mat.uniforms.uInside.value = cameraInside(mesh, cam.position, tmp) ? 1 : 0;
  };
  return mesh;
}

function buildVolumes(): Mesh[] {
  const out: Mesh[] = [lampCone()];
  for (const b of BATTENS) {
    const origin = new Vector3(b.centre.x - BATTEN_SIZE.x / 2, b.centre.y, b.centre.z - BATTEN_SIZE.z / 2);
    // Down from the diffuser: U across the batten, V along its depth, W downwards.
    out.push(
      slab(origin, new Vector3(BATTEN_SIZE.x, 0, 0), new Vector3(0, 0, BATTEN_SIZE.z), new Vector3(0, -BATTEN_SIZE.y, 0), new Color(0.82, 0.86, 1.0), b.strength, 1.6),
    );
  }
  for (const w of WINDOWS) {
    const origin = new Vector3(7.0, WINDOW_Y[0], w.z0);
    out.push(
      slab(
        origin,
        new Vector3(0, 0, w.z1 - w.z0),
        new Vector3(0, WINDOW_Y[1] - WINDOW_Y[0], 0),
        MOON_DIR.clone().multiplyScalar(MOON.length),
        MOON.color,
        MOON.strength,
        1.6,
      ),
    );
  }
  return out.map(watchInside);
}

/** Faint distance haze: far walls sink into cool dark instead of staying crisp. */
function applyFog(scene: Scene): () => void {
  const prev = scene.fog;
  const fog = new FogExp2(new Color(0.0045, 0.0055, 0.008), 0.022);
  scene.fog = fog;
  return () => {
    if (scene.fog === fog) scene.fog = prev;
  };
}

export function Atmosphere() {
  const scene = useThree((s) => s.scene);
  const dpr = useThree((s) => s.viewport.dpr);
  const volumes = useMemo(() => buildVolumes(), []);
  const dust = useMemo(() => dustMotes(260, dpr), [dpr]);

  useEffect(() => applyFog(scene), [scene]);

  useEffect(
    () => () => {
      for (const v of volumes) {
        v.geometry.dispose();
        (v.material as ShaderMaterial).dispose();
      }
      dust.geometry.dispose();
      (dust.material as ShaderMaterial).dispose();
    },
    [volumes, dust],
  );

  return (
    <group name="Atmosphere">
      {volumes.map((v, i) => (
        <primitive key={i} object={v} />
      ))}
      <primitive object={dust} />
    </group>
  );
}
