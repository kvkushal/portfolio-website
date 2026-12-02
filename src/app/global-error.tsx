"use client";

/**
 * Last-resort error UI when the root layout itself fails. It renders its own
 * document without the site's CSS or fonts, so styles are inline.
 */
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100dvh",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          gap: 20,
          padding: "0 8vw",
          background: "#0a0b0d",
          color: "#ecedee",
          fontFamily: "ui-sans-serif, system-ui, sans-serif",
        }}
      >
        <title>Link lost · Kushal KV</title>
        <p style={{ margin: 0, font: "12px ui-monospace, monospace", letterSpacing: "0.14em", color: "#ffb020" }}>
          LINK LOST · THE SITE FAILED TO LOAD
        </p>
        <h1 style={{ margin: 0, fontSize: "clamp(2rem, 4.4vw, 4rem)", letterSpacing: "-0.025em" }}>
          Something broke on my end.
        </h1>
        <div style={{ display: "flex", gap: 16 }}>
          <button
            type="button"
            onClick={retry}
            style={{
              font: "12px ui-monospace, monospace",
              letterSpacing: "0.14em",
              color: "#ecedee",
              background: "transparent",
              border: "1px solid #343a43",
              padding: "12px 16px",
              cursor: "pointer",
            }}
          >
            TRY AGAIN
          </button>
          {/* A full reload on purpose: the root layout failed, so client navigation cannot recover. */}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a href="/" style={{ font: "12px ui-monospace, monospace", letterSpacing: "0.14em", color: "#ff5a1f", padding: "12px 0" }}>
            RELOAD THE HOME PAGE
          </a>
        </div>
      </body>
    </html>
  );
}
