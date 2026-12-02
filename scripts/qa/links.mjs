#!/usr/bin/env node
/**
 * Link check: load every route's HTML from a running server, collect every
 * href and src, and check that each one answers.
 *
 *   node scripts/qa/links.mjs --base http://127.0.0.1:3300
 *
 * Internal URLs must return 200 (or 3xx). External URLs must return 2xx or
 * 3xx; LinkedIn answers bots with 999, which is reported as unverifiable, not
 * as a failure. Exits 1 on any failure.
 */
const arg = (n, d) => {
  const i = process.argv.indexOf(`--${n}`);
  return i >= 0 ? process.argv[i + 1] : d;
};
const base = arg("base", "http://127.0.0.1:3300");
// Canonical and Open Graph URLs point at production; check them against this server.
const SITE = "https://kushalkv.vercel.app";

const SLUGS = ["halo", "g2p", "detectai", "scamshield", "aadhaar-nexus", "hls-monitor", "plantasticcare", "f1-race-predictor"];
const ROUTES = ["/", "/work", ...SLUGS.map((s) => `/work/${s}`), "/lab", "/privacy"];

const urls = new Map(); // url -> Set(route)
for (const route of ROUTES) {
  const html = await (await fetch(base + route)).text();
  for (const m of html.matchAll(/\s(?:href|src|poster)="([^"#]+)"/g)) {
    let u = m[1].replaceAll("&amp;", "&");
    if (u.startsWith("mailto:") || u.startsWith("tel:") || u.startsWith("data:") || u.startsWith("javascript:")) continue;
    if (u.startsWith("/")) u = base + u;
    if (u === SITE || u.startsWith(`${SITE}/`)) u = base + u.slice(SITE.length);
    if (!/^https?:/.test(u)) continue;
    if (!urls.has(u)) urls.set(u, new Set());
    urls.get(u).add(route);
  }
}

function hashCode(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) | 0;
  return h;
}

const failures = [];
const unverifiable = [];
let checked = 0;
await Promise.all(
  [...urls.keys()].map(async (u) => {
    const internal = u.startsWith(base);
    let status = 0;
    try {
      let res = await fetch(u, { method: "HEAD", redirect: "follow", headers: { "user-agent": "Mozilla/5.0 link-check" } });
      if (res.status === 405 || res.status === 403 || res.status === 404) {
        res = await fetch(u, { method: "GET", redirect: "follow", headers: { "user-agent": "Mozilla/5.0 link-check" } });
      }
      status = res.status;
    } catch {
      status = -1;
    }
    if (status === -1 && !internal) {
      // Some hosts (Streamlit Community Cloud) bounce through a cookie
      // round-trip that fetch cannot follow; retry like a browser with curl.
      try {
        const { execFileSync } = await import("node:child_process");
        const jar = `/tmp/kv-links-${Math.abs(hashCode(u))}.txt`;
        const out = execFileSync("curl", ["-sS", "-L", "-m", "40", "-c", jar, "-b", jar, "-o", "/dev/null", "-w", "%{http_code}", "-A", "Mozilla/5.0 link-check", u], { encoding: "utf8" });
        status = Number(out.trim()) || -1;
      } catch {
        status = -1;
      }
    }
    checked += 1;
    const from = [...urls.get(u)].join(", ");
    if (status === 999) unverifiable.push(`${status} ${u} (from ${from})`);
    else if (status < 200 || status >= 400) failures.push(`${status} ${internal ? "INTERNAL" : "external"} ${u} (from ${from})`);
  }),
);

console.log(`${checked} unique URLs checked`);
if (unverifiable.length) console.log(`unverifiable (bot-blocked):\n  ${unverifiable.join("\n  ")}`);
if (failures.length) {
  console.log(`FAILURES:\n  ${failures.join("\n  ")}`);
  process.exit(1);
}
console.log("all links answer");
