import type { NextConfig } from "next";

// Parallel agents run their own dev servers. Each one sets NEXT_DIST_DIR
// (for example ".next-scene") so their build output does not collide.
const distDir = process.env.NEXT_DIST_DIR || ".next";

const isProd = process.env.NODE_ENV === "production";

// PostHog (behaviour analytics) is allowed only when it is configured. Its
// extensions (session replay, heatmaps) load from the matching assets host.
const posthogHost = process.env.NEXT_PUBLIC_POSTHOG_KEY
  ? (process.env.NEXT_PUBLIC_POSTHOG_HOST ?? "https://us.i.posthog.com")
  : "";
const posthogAssets = posthogHost.replace(/^https:\/\/([a-z]+)\.i\.posthog\.com$/, "https://$1-assets.i.posthog.com");
const posthogSrc = posthogHost ? ` ${posthogHost} ${posthogAssets}` : "";

/**
 * Content Security Policy. Static pages rule out nonces (they force dynamic
 * rendering), and Next's inline bootstrap scripts plus the boot overlay's
 * inline script need 'unsafe-inline' for scripts. Everything else is locked to
 * this origin, with two outside services: Cloudinary (demo videos and posters)
 * and Formspree (the contact form). 'wasm-unsafe-eval' is for the meshopt
 * decoder that unpacks the 3D models. Development adds 'unsafe-eval' and
 * websockets for hot reload. See docs/LAUNCH-CHECKLIST.md section 2.
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'${posthogAssets ? ` ${posthogAssets}` : ""}${isProd ? "" : " 'unsafe-eval'"}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://res.cloudinary.com",
  "media-src 'self' blob: https://res.cloudinary.com",
  "font-src 'self' data:",
  // blob: and data: because GLTFLoader fetches each texture packed in a GLB
  // through a blob URL (ImageBitmapLoader), and decoders may read data URIs.
  `connect-src 'self' blob: data: https://formspree.io${posthogSrc}${isProd ? "" : " ws: wss:"}`,
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "frame-src 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self' https://formspree.io",
  "frame-ancestors 'none'",
  // Only on Vercel (always https). Locally, Safari would upgrade the
  // http://127.0.0.1 asset URLs to https and fail to load them.
  ...(process.env.VERCEL ? ["upgrade-insecure-requests"] : []),
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  // OWASP suggests no-referrer; strict-origin keeps referrer domains in analytics.
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
  { key: "X-Permitted-Cross-Domain-Policies", value: "none" },
  { key: "X-DNS-Prefetch-Control", value: "off" },
  {
    key: "Permissions-Policy",
    // Accelerometer and gyroscope stay available to this origin for the lab's
    // fall detector and Chip's flick-to-fall; fullscreen for the demo videos.
    value: [
      "accelerometer=(self)",
      "gyroscope=(self)",
      "fullscreen=(self)",
      "autoplay=(self)",
      "camera=()",
      "microphone=()",
      "geolocation=()",
      "payment=()",
      "usb=()",
      "serial=()",
      "bluetooth=()",
      "hid=()",
      "midi=()",
      "magnetometer=()",
      "display-capture=()",
      "screen-wake-lock=()",
      "publickey-credentials-get=()",
      "xr-spatial-tracking=()",
    ].join(", "),
  },
];

const nextConfig: NextConfig = {
  distDir,
  cacheComponents: true,
  partialPrefetching: true,
  reactStrictMode: true,
  poweredByHeader: false,
  images: {
    formats: ["image/avif", "image/webp"],
    // No remotePatterns: Cloudinary serves only <video>, so the image optimizer
    // accepts local files only and nobody can spend its quota on other URLs.
  },
  env: {
    // BotID for the team radio: off until RADIO_BOTID=on is set in Vercel
    // (it has to be checked on a preview first; see docs/LAUNCH-CHECKLIST.md).
    // Its challenge is served by Vercel, so a local build never includes it.
    NEXT_PUBLIC_BOTID: process.env.VERCEL && process.env.RADIO_BOTID === "on" ? "on" : "off",
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      {
        // 3D models, lightmaps, probes and images keep stable names, so they
        // revalidate hourly instead of being cached as immutable.
        source: "/:dir(models|textures|hdri|images|decoders)/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=3600, stale-while-revalidate=86400" }],
      },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
