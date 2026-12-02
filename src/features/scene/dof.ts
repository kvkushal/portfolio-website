import { BlendFunction, Effect, EffectAttribute } from "postprocessing";
import {
  BasicDepthPacking,
  Camera,
  HalfFloatType,
  LinearFilter,
  Mesh,
  OrthographicCamera,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Uniform,
  Vector2,
  WebGLRenderTarget,
  type DepthPackingStrategies,
  type Texture,
  type TextureDataType,
  type WebGLRenderer,
} from "three";

/**
 * Depth of field as a box prefilter, one gather pass and a fill pass at half
 * the CSS resolution, plus a blend at full resolution. It replaces postprocessing's DepthOfFieldEffect, whose
 * circle-of-confusion, mask and far-field bokeh passes all run at the full
 * canvas size: about 5 to 7 ms a frame on an M4 Pro at DPR 1.25 to 1.5, the
 * largest single cost in the finish. This costs well under a millisecond.
 *
 * Same focus model as before: the blur grows with the distance from the
 * focus plane, smoothstep over `focusRange` (both in metres, set every frame
 * from the camera rail). Behind the focus plane, sharper samples in front do
 * not bleed into the blur, so an in-focus subject keeps a clean edge against
 * a soft background.
 */

const SHARED = /* glsl */ `
uniform highp sampler2D depthBuffer;
uniform float cameraNear;
uniform float cameraFar;
uniform float focusDistance;
uniform float focusRange;

float kvViewDistance( const in float depth ) {
  return -perspectiveDepthToViewZ( depth, cameraNear, cameraFar );
}

// Signed blur amount: 0 in focus, towards 1 far behind, towards -1 in front.
float kvCoc( const in float depth ) {
  float d = kvViewDistance( depth ) - focusDistance;
  return smoothstep( 0.0, focusRange, abs( d ) ) * sign( d );
}
`;

const TAPS = 48;

const QUAD_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4( position.xy, 0.0, 1.0 );
}
`;

// Box-filters the scene down to the blur buffer's size first. Without it the
// gather point-samples the full-resolution frame, and thin bright lines (a
// monitor's bias strip, LED rows, pegboard holes) are hit or missed texel by
// texel, which reads as a mosaic once blurred.
const PREFILTER_FRAG = /* glsl */ `
uniform sampler2D inputBuffer;
uniform vec2 footprint;
varying vec2 vUv;

void main() {
  vec3 c = vec3( 0.0 );
  for ( int y = -1; y <= 1; y++ ) {
    for ( int x = -1; x <= 1; x++ ) {
      c += texture2D( inputBuffer, vUv + vec2( float( x ), float( y ) ) * footprint / 3.0 ).rgb;
    }
  }
  gl_FragColor = vec4( c / 9.0, 1.0 );
}
`;

const GATHER_FRAG = /* glsl */ `
#include <common>
#include <packing>
uniform sampler2D colorBuffer;
uniform vec2 radius;
${SHARED}
varying vec2 vUv;

void main() {
  float c0 = kvCoc( texture2D( depthBuffer, vUv ).r );
  float r0 = abs( c0 );
  vec3 sum = texture2D( colorBuffer, vUv ).rgb;
  float weight = 1.0;
  if ( r0 > 0.002 ) {
    // A fixed golden-angle spiral over the prefiltered frame: the same pattern
    // in every pixel, so the blur is smooth rather than grainy.
    for ( int i = 0; i < ${TAPS}; i++ ) {
      float t = ( float( i ) + 0.5 ) / ${TAPS}.0;
      float a = float( i ) * 2.39996323;
      vec2 suv = vUv + vec2( cos( a ), sin( a ) ) * sqrt( t ) * radius * r0;
      float cs = kvCoc( texture2D( depthBuffer, suv ).r );
      // Level with or behind this pixel: full weight. In front and sharper: only as far as its own blur reaches.
      float w = cs >= c0 - 0.05 ? 1.0 : clamp( abs( cs ) / max( r0, 1e-3 ), 0.0, 1.0 );
      sum += texture2D( colorBuffer, suv ).rgb * w;
      weight += w;
    }
  }
  gl_FragColor = vec4( sum / weight, r0 );
}
`;

// A fixed spiral leaves gaps between its taps (about 0.25 of the blur radius
// apart), which turn a thin bright line into a few parallel copies. A tent
// over the gathered result, as wide as that spacing at each pixel's own blur
// radius, closes them; in-focus pixels (radius 0) are left alone.
const FILL_FRAG = /* glsl */ `
uniform sampler2D gatherBuffer;
uniform vec2 radius;
varying vec2 vUv;

void main() {
  vec4 center = texture2D( gatherBuffer, vUv );
  vec2 step = radius * center.a * 0.35;
  vec3 c = center.rgb * 4.0;
  c += ( texture2D( gatherBuffer, vUv + vec2( step.x, 0.0 ) ).rgb + texture2D( gatherBuffer, vUv - vec2( step.x, 0.0 ) ).rgb
    + texture2D( gatherBuffer, vUv + vec2( 0.0, step.y ) ).rgb + texture2D( gatherBuffer, vUv - vec2( 0.0, step.y ) ).rgb ) * 2.0;
  c += texture2D( gatherBuffer, vUv + step ).rgb + texture2D( gatherBuffer, vUv - step ).rgb
    + texture2D( gatherBuffer, vUv + vec2( step.x, -step.y ) ).rgb + texture2D( gatherBuffer, vUv + vec2( -step.x, step.y ) ).rgb;
  gl_FragColor = vec4( c / 16.0, center.a );
}
`;

const BLEND_FRAG = /* glsl */ `
uniform sampler2D blurBuffer;
uniform float focusDistance;
uniform float focusRange;

void mainImage( const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor ) {
  float d = -getViewZ( depth ) - focusDistance;
  float c = smoothstep( 0.0, focusRange, abs( d ) );
  vec3 blurred = texture2D( blurBuffer, uv ).rgb;
  outputColor = vec4( mix( inputColor.rgb, blurred, smoothstep( 0.04, 0.45, c ) ), inputColor.a );
}
`;

export interface GatherDofOptions {
  focusDistance?: number;
  focusRange?: number;
  /** Largest blur radius as a share of the frame height. */
  radius?: number;
  /** Blur buffer size relative to the canvas (0.5 / pixel ratio gives half the CSS resolution). */
  resolutionScale?: number;
}

export class GatherDofEffect extends Effect {
  private readonly target: WebGLRenderTarget;
  private readonly prefiltered: WebGLRenderTarget;
  private readonly gathered: WebGLRenderTarget;
  private readonly material: ShaderMaterial;
  private readonly prefilter: ShaderMaterial;
  private readonly fill: ShaderMaterial;
  private readonly quad: Mesh;
  private readonly quadScene = new Scene();
  private readonly quadCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly scale: number;
  private radiusShare: number;
  private sceneCamera: Camera | null = null;

  constructor({ focusDistance = 2, focusRange = 1.2, radius = 0.012, resolutionScale = 0.5 }: GatherDofOptions = {}) {
    super("GatherDofEffect", BLEND_FRAG, {
      blendFunction: BlendFunction.NORMAL,
      attributes: EffectAttribute.DEPTH,
      uniforms: new Map<string, Uniform>([
        ["blurBuffer", new Uniform(null)],
        ["focusDistance", new Uniform(focusDistance)],
        ["focusRange", new Uniform(focusRange)],
      ]),
    });
    this.scale = resolutionScale;
    this.radiusShare = radius;
    this.target = new WebGLRenderTarget(1, 1, { minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false, type: HalfFloatType });
    this.target.texture.name = "DoF.Gather";
    this.target.texture.generateMipmaps = false;
    this.prefiltered = this.target.clone();
    this.prefiltered.texture.name = "DoF.Prefilter";
    this.gathered = this.target.clone();
    this.gathered.texture.name = "DoF.Gathered";
    this.uniforms.get("blurBuffer")!.value = this.target.texture;
    this.prefilter = new ShaderMaterial({
      vertexShader: QUAD_VERT,
      fragmentShader: PREFILTER_FRAG,
      uniforms: { inputBuffer: new Uniform(null), footprint: new Uniform(new Vector2(1, 1)) },
      depthTest: false,
      depthWrite: false,
    });
    this.material = new ShaderMaterial({
      vertexShader: QUAD_VERT,
      fragmentShader: GATHER_FRAG,
      uniforms: {
        colorBuffer: new Uniform(this.prefiltered.texture),
        depthBuffer: new Uniform(null),
        cameraNear: new Uniform(0.05),
        cameraFar: new Uniform(40),
        focusDistance: new Uniform(focusDistance),
        focusRange: new Uniform(focusRange),
        radius: new Uniform(new Vector2(radius, radius)),
      },
      depthTest: false,
      depthWrite: false,
    });
    this.fill = new ShaderMaterial({
      vertexShader: QUAD_VERT,
      fragmentShader: FILL_FRAG,
      uniforms: { gatherBuffer: new Uniform(this.gathered.texture), radius: this.material.uniforms.radius },
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new Mesh(new PlaneGeometry(2, 2), this.material);
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);
  }

  /** The scene camera (set by @react-three/postprocessing's wrapEffect). */
  set camera(camera: Camera) {
    this.sceneCamera = camera;
  }

  set mainCamera(camera: Camera) {
    this.sceneCamera = camera;
  }

  get focusDistance(): number {
    return this.uniforms.get("focusDistance")!.value as number;
  }

  set focusDistance(v: number) {
    this.uniforms.get("focusDistance")!.value = v;
    this.material.uniforms.focusDistance.value = v;
  }

  get focusRange(): number {
    return this.uniforms.get("focusRange")!.value as number;
  }

  set focusRange(v: number) {
    this.uniforms.get("focusRange")!.value = v;
    this.material.uniforms.focusRange.value = v;
  }

  setDepthTexture(depthTexture: Texture, depthPacking: DepthPackingStrategies = BasicDepthPacking): void {
    // The gather reads raw depth; only unpacked depth textures are supported (what EffectComposer provides).
    if (depthPacking === BasicDepthPacking) this.material.uniforms.depthBuffer.value = depthTexture;
  }

  update(renderer: WebGLRenderer, inputBuffer: WebGLRenderTarget): void {
    const cam = this.sceneCamera;
    if (cam instanceof PerspectiveCamera) {
      this.material.uniforms.cameraNear.value = cam.near;
      this.material.uniforms.cameraFar.value = cam.far;
    }
    this.prefilter.uniforms.inputBuffer.value = inputBuffer.texture;
    const previous = renderer.getRenderTarget();
    this.quad.material = this.prefilter;
    renderer.setRenderTarget(this.prefiltered);
    renderer.render(this.quadScene, this.quadCamera);
    this.quad.material = this.material;
    renderer.setRenderTarget(this.gathered);
    renderer.render(this.quadScene, this.quadCamera);
    this.quad.material = this.fill;
    renderer.setRenderTarget(this.target);
    renderer.render(this.quadScene, this.quadCamera);
    renderer.setRenderTarget(previous);
  }

  setSize(width: number, height: number): void {
    const w = Math.max(1, Math.round(width * this.scale));
    const h = Math.max(1, Math.round(height * this.scale));
    this.target.setSize(w, h);
    this.prefiltered.setSize(w, h);
    this.gathered.setSize(w, h);
    (this.prefilter.uniforms.footprint.value as Vector2).set(1 / w, 1 / h);
    const aspect = width / Math.max(1, height);
    (this.material.uniforms.radius.value as Vector2).set(this.radiusShare / aspect, this.radiusShare);
  }

  initialize(_renderer: WebGLRenderer, _alpha: boolean, frameBufferType: TextureDataType): void {
    if (frameBufferType === undefined) return;
    this.target.texture.type = frameBufferType;
    this.prefiltered.texture.type = frameBufferType;
    this.gathered.texture.type = frameBufferType;
  }

  dispose(): void {
    super.dispose();
    this.target.dispose();
    this.prefiltered.dispose();
    this.gathered.dispose();
    this.material.dispose();
    this.prefilter.dispose();
    this.fill.dispose();
    this.quad.geometry.dispose();
  }
}
