import {
  Color,
  FloatType,
  HalfFloatType,
  LinearFilter,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  UnsignedByteType,
  Vector2,
  WebGLRenderTarget,
  type Texture,
  type TextureDataType,
  type WebGLRenderer,
} from "three";

/**
 * Cursor trail for the x-ray layer: a small ping-pong render target where the
 * pointer splats soft circles. Density (R) decays and is carried along by a
 * velocity field (G, B) that the pointer stirs and that fades on its own, so
 * the trail drifts a little like ink in water. Board materials sample it in
 * screen space; nothing renders full screen into the main framebuffer.
 */

const SIM_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const SIM_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D uPrev;
uniform vec2 uPoint;
uniform vec2 uLast;
uniform vec2 uVel;
uniform float uAspect;
uniform float uRadius;
uniform float uStrength;
uniform float uDt;
uniform float uDecay;
uniform float uEncode; // 1.0 when the target is 8-bit: velocity is stored offset by 0.5
varying vec2 vUv;

vec2 readVel(vec4 s) { return uEncode > 0.5 ? (s.gb - 0.5) * 4.0 : s.gb; }

float segment(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a;
  vec2 ba = b - a;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-8), 0.0, 1.0);
  return length(pa - ba * h);
}

void main() {
  vec2 asp = vec2(uAspect, 1.0);
  vec2 vel = readVel(texture2D(uPrev, vUv));
  vec4 src = texture2D(uPrev, vUv - vel * uDt);
  float density = src.r * exp(-uDecay * uDt);
  vec2 v = readVel(src) * exp(-2.6 * uDt);
  float d = segment(vUv * asp, uLast * asp, uPoint * asp);
  float splat = exp(-(d * d) / (uRadius * uRadius)) * uStrength;
  density = min(1.0, density + splat);
  v += splat * uVel * 0.45;
  vec2 outV = uEncode > 0.5 ? clamp(v / 4.0 + 0.5, 0.0, 1.0) : v;
  gl_FragColor = vec4(density, outV, 1.0);
}`;

export interface XrayPointer {
  /** Canvas UV, origin bottom-left. */
  x: number;
  y: number;
  /** True while the pointer is over the canvas. */
  inside: boolean;
}

export class XrayMask {
  private a: WebGLRenderTarget;
  private b: WebGLRenderTarget;
  private readonly material: ShaderMaterial;
  private readonly scene = new Scene();
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly quad: Mesh;
  private readonly last = new Vector2(-10, -10);
  private readonly point = new Vector2(-10, -10);
  private hasLast = false;
  private aspect = 1;
  /** CPU estimate of the brightest value left in the mask, to skip idle frames. */
  energy = 0;

  constructor(
    private readonly renderer: WebGLRenderer,
    private readonly width = 224,
  ) {
    const type = XrayMask.pickType(renderer);
    const encode = type === UnsignedByteType ? 1 : 0;
    this.a = this.makeTarget(type, 1);
    this.b = this.makeTarget(type, 1);
    this.material = new ShaderMaterial({
      vertexShader: SIM_VERT,
      fragmentShader: SIM_FRAG,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uPrev: { value: this.a.texture },
        uPoint: { value: this.point },
        uLast: { value: this.last },
        uVel: { value: new Vector2() },
        uAspect: { value: 1 },
        uRadius: { value: 0.095 },
        uStrength: { value: 0 },
        uDt: { value: 1 / 60 },
        uDecay: { value: 0.85 },
        uEncode: { value: encode },
      },
    });
    this.quad = new Mesh(new PlaneGeometry(2, 2), this.material);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
    this.clear();
  }

  private static pickType(renderer: WebGLRenderer): TextureDataType {
    const ext = renderer.extensions;
    if (ext.has("EXT_color_buffer_float")) return HalfFloatType;
    if (ext.has("EXT_color_buffer_half_float")) return HalfFloatType;
    if (ext.has("WEBGL_color_buffer_float")) return FloatType;
    return UnsignedByteType;
  }

  private makeTarget(type: TextureDataType, aspect: number): WebGLRenderTarget {
    const h = Math.max(32, Math.round(this.width / Math.max(0.25, aspect)));
    return new WebGLRenderTarget(this.width, h, {
      type,
      format: RGBAFormat,
      minFilter: LinearFilter,
      magFilter: LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
      generateMipmaps: false,
    });
  }

  get texture(): Texture {
    return this.a.texture;
  }

  setAspect(aspect: number): void {
    if (Math.abs(aspect - this.aspect) < 0.01) return;
    this.aspect = aspect;
    const h = Math.max(32, Math.round(this.width / Math.max(0.25, aspect)));
    this.a.setSize(this.width, h);
    this.b.setSize(this.width, h);
    this.material.uniforms.uAspect.value = aspect;
    this.clear();
  }

  clear(): void {
    const r = this.renderer;
    const prevTarget = r.getRenderTarget();
    const prevColor = r.getClearColor(new Color());
    const prevAlpha = r.getClearAlpha();
    // zero velocity is stored as 0.5 in 8-bit targets
    r.setClearColor(this.material.uniforms.uEncode.value === 1 ? 0x008080 : 0x000000, 0);
    for (const t of [this.a, this.b]) {
      r.setRenderTarget(t);
      r.clear(true, false, false);
    }
    r.setClearColor(prevColor, prevAlpha);
    r.setRenderTarget(prevTarget);
    this.energy = 0;
    this.hasLast = false;
  }

  /**
   * Advance the trail. `pointer` is in canvas UV; `strength` scales the splat
   * (0 when the x-ray is off, so the trail just fades).
   */
  step(dt: number, pointer: XrayPointer, strength: number): void {
    const u = this.material.uniforms;
    const d = Math.min(0.05, Math.max(1 / 240, dt));
    let splat = 0;
    if (pointer.inside && strength > 0) {
      this.point.set(pointer.x, pointer.y);
      if (!this.hasLast) {
        this.last.copy(this.point);
        this.hasLast = true;
      }
      const dx = this.point.x - this.last.x;
      const dy = this.point.y - this.last.y;
      const speed = Math.hypot(dx * this.aspect, dy) / d;
      // a resting cursor keeps a small lens open; movement paints a trail
      splat = strength * Math.min(1, 0.16 + speed * 0.35) * (d * 60) * 0.42;
      (u.uVel.value as Vector2).set(dx / d, dy / d).clampLength(0, 3);
    } else {
      this.hasLast = false;
      (u.uVel.value as Vector2).set(0, 0);
      this.point.set(-10, -10);
      this.last.set(-10, -10);
    }
    this.energy = Math.min(1, this.energy * Math.exp(-0.85 * d) + splat);
    if (this.energy < 0.003 && splat === 0) {
      this.energy = 0;
      return;
    }
    u.uStrength.value = splat;
    u.uDt.value = d;
    u.uPrev.value = this.a.texture;
    const prev = this.renderer.getRenderTarget();
    const autoClear = this.renderer.autoClear;
    this.renderer.autoClear = false;
    this.renderer.setRenderTarget(this.b);
    this.renderer.render(this.scene, this.camera);
    this.renderer.setRenderTarget(prev);
    this.renderer.autoClear = autoClear;
    const t = this.a;
    this.a = this.b;
    this.b = t;
    this.last.copy(this.point);
  }

  dispose(): void {
    this.a.dispose();
    this.b.dispose();
    this.material.dispose();
    this.quad.geometry.dispose();
  }
}
