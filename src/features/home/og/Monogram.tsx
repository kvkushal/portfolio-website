/**
 * The "K" monogram for the favicon and the Apple touch icon: the K from the
 * hero's Instrument Serif Italic on the site's night background, with the
 * signal-orange square the site uses as its accent. Rendered by next/og, so
 * only inline styles and flex layout.
 */

export const MONOGRAM_FONT = "src/features/home/og/fonts/instrument-serif-italic.ttf";

export function Monogram({ px }: { px: number }) {
  return (
    <div
      style={{
        width: px,
        height: px,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        position: "relative",
        background: "#0a0b0d",
        borderRadius: Math.round(px * 0.22),
      }}
    >
      <div
        style={{
          display: "flex",
          fontFamily: "Instrument Serif",
          fontStyle: "italic",
          fontSize: Math.round(px * 0.9),
          lineHeight: 1,
          color: "#ecedee",
          marginTop: Math.round(px * 0.06),
          marginRight: Math.round(px * 0.06),
        }}
      >
        K
      </div>
      <div
        style={{
          position: "absolute",
          right: Math.round(px * 0.14),
          bottom: Math.round(px * 0.16),
          width: Math.max(2, Math.round(px * 0.13)),
          height: Math.max(2, Math.round(px * 0.13)),
          background: "#ff5a1f",
        }}
      />
    </div>
  );
}
