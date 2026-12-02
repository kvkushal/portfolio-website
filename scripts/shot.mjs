#!/usr/bin/env node
/**
 * Screenshot a page with real GPU WebGL (Metal) in headless Chromium.
 *
 *   node scripts/shot.mjs <url> <out.png> [--w 1440] [--h 900] [--wait 2500]
 *        [--scroll 0,1200,2400] [--mobile] [--full]
 *
 * --scroll takes comma-separated scrollY values; one screenshot per value,
 * suffixed -0, -1, ... Requires the dev server to be running. Output paths
 * should be outside the repo (for example /tmp/kv-agents/<name>/).
 */
import { chromium, devices } from "playwright";

const [url, out, ...rest] = process.argv.slice(2);
if (!url || !out) {
  console.error("usage: node scripts/shot.mjs <url> <out.png> [--w N] [--h N] [--wait ms] [--scroll a,b,c] [--mobile] [--full]");
  process.exit(1);
}

const opt = (name, fallback) => {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 ? rest[i + 1] : fallback;
};
const flag = (name) => rest.includes(`--${name}`);

const width = Number(opt("w", 1440));
const height = Number(opt("h", 900));
const wait = Number(opt("wait", 2500));
const scrolls = opt("scroll", "")
  .split(",")
  .filter(Boolean)
  .map(Number);

const browser = await chromium.launch({
  headless: true,
  channel: "chromium",
  args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"],
});

const context = flag("mobile")
  ? await browser.newContext({ ...devices["iPhone 15"] })
  : await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
const page = await context.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => {
  if (m.type() === "error") errors.push(m.text());
});

await page.goto(url, { waitUntil: "networkidle" });
await page.waitForTimeout(wait);

const base = out.replace(/\.png$/, "");
if (scrolls.length === 0) {
  await page.screenshot({ path: out, fullPage: flag("full") });
  console.log(out);
} else {
  for (const [i, y] of scrolls.entries()) {
    await page.evaluate((top) => window.scrollTo({ top, behavior: "instant" }), y);
    await page.waitForTimeout(Math.max(800, wait / 2));
    const file = `${base}-${i}.png`;
    await page.screenshot({ path: file });
    console.log(file);
  }
}

if (errors.length) {
  console.log("--- page errors ---");
  for (const e of errors) console.log(e);
}
await browser.close();
