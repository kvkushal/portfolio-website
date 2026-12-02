/**
 * Debounced screen visibility. Each check (every few frames) gives a raw
 * yes or no; the screen flips only after the raw answer has held for a few
 * checks in a row, so a ray grazing a shelf edge or a screen at the frame's
 * border does not make it blink between live content and the idle signal.
 */
export interface VisibilityState {
  shown: boolean;
  /** Checks in a row that disagreed with `shown`. */
  against: number;
}

export interface VisibilityRule {
  /** Checks in a row that must say "visible" before showing. */
  showAfter: number;
  /** Checks in a row that must say "hidden" before hiding. */
  hideAfter: number;
}

/** Show quickly (content should be there when the camera arrives), hide reluctantly. */
export const SCREEN_VISIBILITY: VisibilityRule = { showAfter: 1, hideAfter: 4 };

export function nextVisibility(state: VisibilityState, visibleNow: boolean, rule: VisibilityRule = SCREEN_VISIBILITY): VisibilityState {
  if (visibleNow === state.shown) return state.against === 0 ? state : { shown: state.shown, against: 0 };
  const against = state.against + 1;
  const needed = state.shown ? rule.hideAfter : rule.showAfter;
  return against >= needed ? { shown: visibleNow, against: 0 } : { shown: state.shown, against };
}

/**
 * Whether a point in normalised device coordinates is near enough to the
 * frame to count as on screen. The margin is wider for hiding than for
 * showing, so a screen on the frame edge does not flip each check.
 */
export function inFrame(x: number, y: number, z: number, shown: boolean): boolean {
  const limit = shown ? 1.45 : 1.25;
  return Math.abs(x) < limit && Math.abs(y) < limit && z < 1;
}
