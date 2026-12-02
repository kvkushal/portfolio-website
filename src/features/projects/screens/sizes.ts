/**
 * Design sizes of the garage screens this workstream fills, copied from
 * SCREEN_SPECS in features/scene (docs/HANDOFF.md 6.4).
 *
 * They are copied, not imported, on purpose: features/scene's index also
 * exports the R3F canvas, so a value import from it would pull three.js into
 * every page that imports this workstream's index, including the lite home
 * page. sizes.test.ts reads the scene contract's source and fails if the two
 * ever differ.
 */
export const SCREEN_SIZE = {
  SCREEN_MAP: { width: 1600, height: 900 },
  SCREEN_MESSAGE: { width: 1600, height: 900 },
  SCREEN_STRATEGY: { width: 1600, height: 900 },
  SCREEN_TV_1: { width: 1280, height: 720 },
  SCREEN_TV_2: { width: 1280, height: 720 },
  SCREEN_TV_3: { width: 1280, height: 720 },
  SCREEN_TV_4: { width: 1280, height: 720 },
  SCREEN_PHONE: { width: 390, height: 844 },
} as const;

export type ProjectScreenName = keyof typeof SCREEN_SIZE;
