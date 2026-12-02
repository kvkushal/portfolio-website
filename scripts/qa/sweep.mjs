#!/usr/bin/env node
/**
 * QA sweep: visit every route at several viewports and tiers with the real GPU,
 * record console errors and warnings, CSP violations, failed requests and page
 * errors, and save a screenshot of each.
 *
 *   node scripts/qa/sweep.mjs --base http://127.0.0.1:3300 --out /tmp/kv-qa/sweep [--quick]
 *
 * Exits 1 if anything was recorded. Output: <out>/report.json and PNGs.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { chromium, devices } from "playwright";

const arg = (n, d) => {
  const i = process.argv.indexOf(`--${n}`);
  return i >= 0 ? process.argv[i + 1] : d;
};
const base = arg("base", "http://127.0.0.1:3300");
const out = arg("out", "/tmp/kv-qa/sweep");
const quick = process.argv.includes("--quick");

const SLUGS = ["halo", "g2p", "detectai", "scamshield", "aadhaar-nexus", "hls-monitor", "plantasticcare", "f1-race-predictor"];
const ROUTES = ["/", "/work", ...SLUGS.map((s) => `/work/${s}`), "/lab", "/privacy", "/this-page-does-not-exist"];
const VIEWPORTS = quick
  ? [{ name: "desktop", viewport: { width: 1440, height: 900 } }, { name: "iphone", device: "iPhone 15" }]
  : [
      { name: "desktop", viewport: { width: 1440, height: 900 } },
      { name: "wide", viewport: { width: 1920, height: 1080 } },
      { name: "laptop", viewport: { width: 1280, height: 800 } },
      { name: "tablet", device: "iPad (gen 7)" },
      { name: "iphone", device: "iPhone 15" },
      { name: "pixel", device: "Pixel 7" },
      { name: "narrow", viewport: { width: 320, height: 640 } },
    ];
const TIERS = ["full", "lite"];

await mkdir(out, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  channel: "chromium",
  args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"],
});

const findings = [];
for (const vp of VIEWPORTS) {
  const ctxOpts = vp.device ? { ...devices[vp.device] } : { viewport: vp.viewport };
  for (const tier of TIERS) {
    if (vp.device && tier === "full") continue; // touch devices always get lite
    const context = await browser.newContext(ctxOpts);
    for (const route of ROUTES) {
      const page = await context.newPage();
      const rec = { route, viewport: vp.name, tier, status: 0, issues: [] };
      page.on("console", (m) => {
        const text = m.text();
        // The 404 route's own document load is expected to log a 404.
        if (route === "/this-page-does-not-exist" && text.includes("404")) return;
        if (m.type() === "error" || m.type() === "warning") rec.issues.push(`${m.type()}: ${text.slice(0, 300)}`);
      });
      page.on("pageerror", (e) => rec.issues.push(`pageerror: ${String(e).slice(0, 300)}`));
      page.on("requestfailed", (r) => {
        const u = r.url();
        if (!u.includes("/_vercel/")) rec.issues.push(`requestfailed: ${u} ${r.failure()?.errorText ?? ""}`);
      });
      page.on("response", (r) => {
        const u = r.url();
        if (r.status() >= 400 && !u.includes("/_vercel/") && !u.includes("/this-page-does-not-exist"))
          rec.issues.push(`http ${r.status()}: ${u}`);
      });
      await page.addInitScript(() => {
        document.addEventListener("securitypolicyviolation", (e) => {
          console.error(`CSP violation: ${e.violatedDirective} blocked ${e.blockedURI || "(inline)"} in ${e.sourceFile || "?"}`);
        });
      });
      const sep = route.includes("?") ? "&" : "?";
      try {
        const res = await page.goto(`${base}${route}${sep}tier=${tier}`, { waitUntil: "networkidle", timeout: 45000 });
        rec.status = res?.status() ?? 0;
        await page.waitForTimeout(tier === "full" && route === "/" ? 5000 : 1500);
        const hScroll = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        if (hScroll > 1) rec.issues.push(`horizontal overflow: ${hScroll}px`);
        const name = `${vp.name}-${tier}-${route.replace(/\W+/g, "_") || "home"}.png`;
        await page.screenshot({ path: `${out}/${name}` });
        rec.shot = name;
      } catch (e) {
        rec.issues.push(`navigation: ${String(e).slice(0, 200)}`);
      }
      if (route === "/this-page-does-not-exist" && rec.status !== 404) rec.issues.push(`404 page returned ${rec.status}`);
      findings.push(rec);
      await page.close();
    }
    await context.close();
  }
}
await browser.close();

const bad = findings.filter((f) => f.issues.length);
await writeFile(`${out}/report.json`, JSON.stringify({ base, findings }, null, 2));
console.log(`${findings.length} page loads, ${bad.length} with issues`);
for (const f of bad) {
  console.log(`\n${f.viewport}/${f.tier} ${f.route} (${f.status})`);
  for (const i of [...new Set(f.issues)].slice(0, 12)) console.log(`  - ${i}`);
}
process.exit(bad.length ? 1 : 0);
