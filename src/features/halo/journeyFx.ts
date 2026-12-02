import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  CubicBezierCurve3,
  CurvePath,
  DoubleSide,
  Group,
  LineCurve3,
  Mesh,
  MeshBasicMaterial,
  RingGeometry,
  ShaderMaterial,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  TubeGeometry,
  Vector3,
  type Curve,
} from "three";

/**
 * Light for the packet journey: one pulse that rides whichever hop is active,
 * a glowing trail per hop, a chirp ribbon for the LoRa hop (an up-chirp
 * pattern sliding along the link) and ripples where a radio transmits. All
 * additive and unlit, bright enough for the scene's bloom to pick up.
 */

const SIGNAL = new Color("#ff5a1f");
const PAPER = new Color("#ecedee");

/** A lifted arc between two points, as a cubic Bezier. */
export function arc(from: Vector3, to: Vector3, lift: number, up = new Vector3(0, 1, 0)): CubicBezierCurve3 {
  const dir = to.clone().sub(from);
  const c1 = from.clone().addScaledVector(dir, 0.22).addScaledVector(up, lift);
  const c2 = to.clone().addScaledVector(dir, -0.22).addScaledVector(up, lift);
  return new CubicBezierCurve3(from.clone(), c1, c2, to.clone());
}

/**
 * The hand-off to a pit wall screen: up from the laptop, across the room and
 * down into the screen face-on (along its normal), so a camera in front of
 * the pit wall sees the packet arrive on the screen instead of from behind it.
 */
export function landingArc(from: Vector3, to: Vector3, normal: Vector3, up = new Vector3(0, 1, 0)): CubicBezierCurve3 {
  const d = from.distanceTo(to);
  const lift = Math.max(0.12, d * 0.3);
  const c1 = from.clone().lerp(to, 0.2).addScaledVector(up, lift);
  const c2 = to.clone().addScaledVector(normal, Math.min(1.3, d * 0.2)).addScaledVector(up, lift * 0.3);
  return new CubicBezierCurve3(from.clone(), c1, c2, to.clone());
}

/** A polyline (for the USB cable) followed by a lifted arc to a target. */
export function cableThen(points: Vector3[], target: Vector3, lift: number): CurvePath<Vector3> {
  const path = new CurvePath<Vector3>();
  for (let i = 0; i < points.length - 1; i++) path.add(new LineCurve3(points[i].clone(), points[i + 1].clone()));
  const end = points[points.length - 1];
  path.add(arc(end, target, lift));
  return path;
}

const TRAIL_VERT = /* glsl */ `
varying float vU;
void main() {
  vU = uv.x;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const TRAIL_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uBase;
uniform float uHead;
uniform float uLen;
uniform float uOpacity;
uniform float uPath;
varying float vU;
void main() {
  float d = uHead - vU;
  float tail = d >= 0.0 ? pow(1.0 - clamp(d / uLen, 0.0, 1.0), 2.2) : 0.0;
  float head = smoothstep(0.012, 0.0, abs(d)) * step(0.0, uHead) * step(uHead, 0.999);
  float done = step(vU, uHead);
  // HDR: the safety orange is dark in luminance, so the head and tail run hot enough for the scene's bloom (threshold ~2.6).
  vec3 col = uColor * (tail * 9.0 + head * 16.0) + uBase * uPath * (0.35 + 0.65 * done);
  float a = clamp(tail + head + uPath * (0.25 + 0.4 * done), 0.0, 1.0);
  gl_FragColor = vec4(col * uOpacity, a * uOpacity);
}`;

export class Trail {
  readonly mesh: Mesh<TubeGeometry, ShaderMaterial>;
  constructor(
    readonly curve: Curve<Vector3>,
    radius = 0.0011,
    segments = 220,
  ) {
    const geo = new TubeGeometry(curve, segments, radius, 6, false);
    const mat = new ShaderMaterial({
      vertexShader: TRAIL_VERT,
      fragmentShader: TRAIL_FRAG,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      toneMapped: false,
      uniforms: {
        uColor: { value: SIGNAL.clone() },
        uBase: { value: PAPER.clone().multiplyScalar(0.25) },
        uHead: { value: -1 },
        uLen: { value: 0.28 },
        uOpacity: { value: 0 },
        uPath: { value: 0 },
      },
    });
    this.mesh = new Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10;
  }

  set(head: number, opacity: number, path: number): void {
    const u = this.mesh.material.uniforms;
    u.uHead.value = head;
    u.uOpacity.value = opacity;
    u.uPath.value = path;
    this.mesh.visible = opacity > 0.001;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

const CHIRP_VERT = /* glsl */ `
attribute float aSide;
attribute vec3 aTangent;
uniform float uWidth;
varying float vSide;
varying float vU;
void main() {
  vSide = aSide;
  vU = uv.x;
  vec4 world = modelMatrix * vec4(position, 1.0);
  vec3 t = normalize(mat3(modelMatrix) * aTangent);
  vec3 toCam = normalize(cameraPosition - world.xyz);
  vec3 side = normalize(cross(t, toCam));
  world.xyz += side * aSide * uWidth;
  gl_Position = projectionMatrix * viewMatrix * world;
}`;

// LoRa chirp spread spectrum: each symbol is a tone sweeping up in frequency.
// The pattern slides along the link inside a window that follows the packet.
const CHIRP_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uHead;
uniform float uLen;
uniform float uOpacity;
uniform float uSymbols;
uniform float uShift;
varying float vSide;
varying float vU;
void main() {
  float s = vU * uSymbols - uShift;
  float k = fract(s);
  float phase = 6.2831853 * (1.5 * k + 2.4 * k * k);
  float wave = sin(phase) * 0.62;
  float dist = abs(vSide - wave);
  float aa = fwidth(vSide) * 1.4 + 0.05;
  float line = 1.0 - smoothstep(0.0, aa, dist);
  float win = smoothstep(uHead - uLen, uHead - uLen + 0.06, vU) * (1.0 - smoothstep(uHead - 0.005, uHead + 0.02, vU));
  float edgeFade = smoothstep(0.0, 0.04, vU) * smoothstep(1.0, 0.96, vU);
  float a = line * win * edgeFade * uOpacity;
  gl_FragColor = vec4(uColor * a * 7.0, a);
}`;

export class Chirp {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  constructor(curve: Curve<Vector3>, width = 0.012, samples = 320) {
    const pos = new Float32Array((samples + 1) * 2 * 3);
    const tan = new Float32Array((samples + 1) * 2 * 3);
    const side = new Float32Array((samples + 1) * 2);
    const uv = new Float32Array((samples + 1) * 2 * 2);
    const idx: number[] = [];
    const p = new Vector3();
    const t = new Vector3();
    for (let i = 0; i <= samples; i++) {
      const u = i / samples;
      curve.getPointAt(u, p);
      curve.getTangentAt(u, t);
      for (let s = 0; s < 2; s++) {
        const k = i * 2 + s;
        pos.set([p.x, p.y, p.z], k * 3);
        tan.set([t.x, t.y, t.z], k * 3);
        side[k] = s === 0 ? -1 : 1;
        uv.set([u, s], k * 2);
      }
      if (i < samples) {
        const a = i * 2;
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    const geo = new BufferGeometry();
    geo.setAttribute("position", new BufferAttribute(pos, 3));
    geo.setAttribute("aTangent", new BufferAttribute(tan, 3));
    geo.setAttribute("aSide", new BufferAttribute(side, 1));
    geo.setAttribute("uv", new BufferAttribute(uv, 2));
    geo.setIndex(idx);
    const mat = new ShaderMaterial({
      vertexShader: CHIRP_VERT,
      fragmentShader: CHIRP_FRAG,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      blending: AdditiveBlending,
      toneMapped: false,
      uniforms: {
        uColor: { value: SIGNAL.clone() },
        uWidth: { value: width },
        uHead: { value: -1 },
        uLen: { value: 0.42 },
        uOpacity: { value: 0 },
        uSymbols: { value: 11 },
        uShift: { value: 0 },
      },
    });
    this.mesh = new Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 11;
  }

  set(head: number, opacity: number, shift: number): void {
    const u = this.mesh.material.uniforms;
    u.uHead.value = head;
    u.uOpacity.value = opacity;
    u.uShift.value = shift;
    this.mesh.visible = opacity > 0.001;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

let glowTexture: CanvasTexture | null = null;
function glow(): CanvasTexture {
  if (glowTexture) return glowTexture;
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d");
  if (g) {
    const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grd.addColorStop(0, "rgba(255,255,255,1)");
    grd.addColorStop(0.18, "rgba(255,200,170,0.85)");
    grd.addColorStop(0.45, "rgba(255,110,50,0.25)");
    grd.addColorStop(1, "rgba(255,90,31,0)");
    g.fillStyle = grd;
    g.fillRect(0, 0, 128, 128);
  }
  glowTexture = new CanvasTexture(c);
  glowTexture.colorSpace = SRGBColorSpace;
  return glowTexture;
}

export class Pulse {
  readonly group = new Group();
  private readonly core: Mesh<SphereGeometry, MeshBasicMaterial>;
  private readonly halo: Sprite;
  constructor(radius = 0.0022) {
    this.core = new Mesh(
      new SphereGeometry(radius, 16, 12),
      new MeshBasicMaterial({ color: new Color(1, 0.62, 0.42).multiplyScalar(9), toneMapped: false, transparent: true }),
    );
    this.halo = new Sprite(
      new SpriteMaterial({ map: glow(), color: SIGNAL.clone().multiplyScalar(4.5), blending: AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false }),
    );
    this.halo.scale.setScalar(radius * 11);
    this.group.add(this.core, this.halo);
    this.group.renderOrder = 12;
    this.group.visible = false;
  }

  set(position: Vector3 | null, opacity: number, scale = 1): void {
    if (!position || opacity <= 0.001) {
      this.group.visible = false;
      return;
    }
    this.group.visible = true;
    this.group.position.copy(position);
    this.group.scale.setScalar(scale);
    this.core.material.opacity = opacity;
    this.halo.material.opacity = opacity * 0.9;
  }

  dispose(): void {
    this.core.geometry.dispose();
    this.core.material.dispose();
    this.halo.material.dispose();
  }
}

/** Expanding rings on the bench where a radio transmits. */
export class Ripples {
  readonly group = new Group();
  private readonly rings: Mesh<RingGeometry, MeshBasicMaterial>[] = [];
  constructor(
    count = 3,
    private readonly maxRadius = 0.05,
  ) {
    for (let i = 0; i < count; i++) {
      const m = new Mesh(
        new RingGeometry(0.96, 1, 64),
        new MeshBasicMaterial({ color: SIGNAL.clone().multiplyScalar(4.5), transparent: true, depthWrite: false, blending: AdditiveBlending, toneMapped: false, side: DoubleSide }),
      );
      m.rotation.x = -Math.PI / 2;
      this.rings.push(m);
      this.group.add(m);
    }
    this.group.visible = false;
  }

  /** t in 0..1 over the emission; rings start staggered. */
  set(position: Vector3 | null, t: number, opacity: number): void {
    if (!position || opacity <= 0.001 || t <= 0 || t >= 1) {
      this.group.visible = false;
      return;
    }
    this.group.visible = true;
    this.group.position.copy(position);
    this.rings.forEach((r, i) => {
      const local = Math.min(1, Math.max(0, (t - i * 0.18) / 0.64));
      const radius = 0.004 + local * this.maxRadius;
      r.scale.setScalar(radius);
      r.material.opacity = (local > 0 && local < 1 ? Math.pow(1 - local, 1.6) : 0) * opacity;
    });
  }

  dispose(): void {
    for (const r of this.rings) {
      r.geometry.dispose();
      r.material.dispose();
    }
  }
}
