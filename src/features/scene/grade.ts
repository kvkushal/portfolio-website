import { BlendFunction, Effect } from "postprocessing";
import { Uniform, Vector3 } from "three";

/**
 * Night grade, applied after AgX tone mapping: shadows lean cool and get a
 * faint blue lift (deep, not crushed), highlights lean warm, so the task lamp
 * and the safety orange read warm against cool monitor light. Tints keep
 * their luminance close to 1, so the grade shifts hue, not exposure.
 */
const FRAGMENT = /* glsl */ `
uniform vec3 uShadowTint;
uniform vec3 uHighlightTint;
uniform vec3 uLift;
uniform float uAmount;

void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec3 c = inputColor.rgb;
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float sh = 1.0 - smoothstep(0.0, 0.3, l);
  float hi = smoothstep(0.35, 0.95, l);
  c *= mix(vec3(1.0), uShadowTint, sh * uAmount);
  c *= mix(vec3(1.0), uHighlightTint, hi * uAmount);
  c += uLift * sh * uAmount;
  outputColor = vec4(c, inputColor.a);
}
`;

export interface GradeOptions {
  shadowTint?: [number, number, number];
  highlightTint?: [number, number, number];
  lift?: [number, number, number];
  amount?: number;
}

export class GradeEffect extends Effect {
  constructor({
    shadowTint = [0.9, 0.985, 1.13],
    highlightTint = [1.05, 1.0, 0.92],
    lift = [0.0, 0.0022, 0.0055],
    amount = 1,
  }: GradeOptions = {}) {
    super("GradeEffect", FRAGMENT, {
      blendFunction: BlendFunction.NORMAL,
      uniforms: new Map<string, Uniform>([
        ["uShadowTint", new Uniform(new Vector3(...shadowTint))],
        ["uHighlightTint", new Uniform(new Vector3(...highlightTint))],
        ["uLift", new Uniform(new Vector3(...lift))],
        ["uAmount", new Uniform(amount)],
      ]),
    });
  }
}
