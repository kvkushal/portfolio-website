/**
 * Legibility shading for overlays on the 3D scene. Each scrim is taller than
 * the sticky overlay it sits in, with its darkest point at the viewport edge
 * and a fade beyond it, so when the overlay scrolls away there is no hard
 * line across the scene.
 */

const NIGHT = "10 11 13";

export function BottomScrim({ strength = 0.9 }: { strength?: number }) {
  const a = (k: number) => `rgb(${NIGHT} / ${(strength * k).toFixed(3)})`;
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 top-0 h-[170%]"
      style={{
        // The overlay's bottom edge (the viewport bottom while pinned) is at 58.8%.
        background: `linear-gradient(to bottom, ${a(0)} 0%, ${a(0)} 22%, ${a(0.6)} 40%, ${a(1)} 58.8%, ${a(0.35)} 78%, ${a(0)} 100%)`,
      }}
    />
  );
}

export function TopScrim({ strength = 0.8 }: { strength?: number }) {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 top-0 h-[58%]"
      style={{
        background: `linear-gradient(to bottom, rgb(${NIGHT} / ${strength}) 0%, rgb(${NIGHT} / ${(strength * 0.55).toFixed(3)}) 45%, rgb(${NIGHT} / 0) 100%)`,
      }}
    />
  );
}
