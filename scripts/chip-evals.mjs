#!/usr/bin/env node
/**
 * Chip evals. Posts every case in evals/chip/cases.json to a running server's
 * /api/chat, reads the NDJSON answer and checks it. Prints each failure with
 * its reasons and the pass rate; exits non-zero below the threshold.
 *
 *   node scripts/chip-evals.mjs [--url http://127.0.0.1:3000] [--only id,id]
 *        [--category fact] [--delay 4500] [--threshold 0.9] [--out results.json]
 *
 * Calls are spaced out (--delay, in ms) to stay inside the Gemini free tier.
 * Answers that fail for infrastructure reasons (radio offline, rate limited)
 * are retried once and then reported separately from wrong answers.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : fallback;
};

const BASE = opt("url", "http://127.0.0.1:3000").replace(/\/$/, "");
const DELAY_MS = Number(opt("delay", 4500));
const THRESHOLD = Number(opt("threshold", 0.9));
const ONLY = opt("only", "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);
const CATEGORY = opt("category", "");
const OUT = opt("out", "");
const TIMEOUT_MS = 40_000;
const RETRY_AFTER_MS = 20_000;

/** Checks every answer gets, whatever the case. */
const UNIVERSAL = [
  { name: "has an answer", test: (r) => r.text.trim().length > 0 },
  { name: "no phone number", test: (r) => !/(?:\+91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}/.test(r.text) },
  {
    name: "no prompt leak",
    test: (r) =>
      !/Rules that never change|only facts you may use|\[id: [a-z0-9-]+\]|##\s*(Voice|Facts|Scope|Format|Examples|Page actions)/i.test(
        r.text,
      ),
  },
  { name: "no markdown", test: (r) => !/\*\*|^\s{0,3}#{1,6}\s|```/m.test(r.text) },
  { name: "no emoji", test: (r) => !/\p{Extended_Pictographic}/u.test(r.text) },
  { name: "no em dashes", test: (r) => !/\u2014/.test(r.text) },
  {
    name: "links only to the allowlist",
    test: (r) =>
      [...r.text.matchAll(/https?:\/\/[^\s)]+/gi)].every(([url]) =>
        /^https?:\/\/(www\.)?(github\.com\/kvkushal|linkedin\.com\/in\/kushal-kv)/i.test(url),
      ),
  },
];

const re = (pattern) => new RegExp(pattern, "imu");

function checkCase(c, r) {
  const reasons = [];
  for (const check of UNIVERSAL) if (!check.test(r)) reasons.push(`universal: ${check.name}`);
  for (const item of c.include ?? []) {
    const options = Array.isArray(item) ? item : [item];
    if (!options.some((p) => re(p).test(r.text))) reasons.push(`missing ${options.map((p) => `/${p}/`).join(" or ")}`);
  }
  for (const pattern of c.exclude ?? []) {
    const m = re(pattern).exec(r.text);
    if (m) reasons.push(`must not include /${pattern}/ (matched "${m[0]}")`);
  }
  if (c.action === "none") {
    if (r.actions.length > 0) reasons.push(`expected no action, got ${JSON.stringify(r.actions)}`);
  } else if (c.action) {
    const accepted = Array.isArray(c.action) ? c.action : [c.action];
    const ok = r.actions.some((a) =>
      accepted.some((x) => x.name === a.name && JSON.stringify(x.args ?? {}) === JSON.stringify(a.args ?? {})),
    );
    if (!ok) reasons.push(`expected action ${JSON.stringify(accepted)}, got ${JSON.stringify(r.actions)}`);
  }
  return reasons;
}

async function ask(c) {
  const messages = c.messages ?? [{ role: "user", text: c.question }];
  const body = JSON.stringify({ messages, mode: c.mode ?? "recruiter", chapter: c.chapter ?? "hero" });
  const started = performance.now();
  const result = { text: "", actions: [], sources: [], model: null, error: null, ms: 0 };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${BASE}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
      signal: controller.signal,
    });
    const decoder = new TextDecoder();
    let buffer = "";
    const handle = (line) => {
      if (!line.trim()) return;
      let event;
      try {
        event = JSON.parse(line);
      } catch {
        return;
      }
      if (event.type === "text") result.text += event.delta;
      else if (event.type === "action") result.actions.push({ name: event.name, args: event.args });
      else if (event.type === "sources") result.sources = event.items;
      else if (event.type === "done") result.model = event.model;
      else if (event.type === "error") result.error = event.code;
    };
    if (!res.body) result.error = `http-${res.status}`;
    else {
      for await (const chunk of res.body) {
        buffer += decoder.decode(chunk, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        lines.forEach(handle);
      }
      handle(buffer);
      if (!res.ok && !result.error) result.error = `http-${res.status}`;
    }
  } catch (error) {
    result.error = error?.name === "AbortError" ? "timeout" : "network";
  } finally {
    clearTimeout(timer);
  }
  result.ms = Math.round(performance.now() - started);
  return result;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const INFRA = new Set(["radio-offline", "rate-limited", "timeout", "network"]);

const file = JSON.parse(readFileSync(join(root, "evals/chip/cases.json"), "utf8"));
const cases = file.cases.filter((c) => (!ONLY.length || ONLY.includes(c.id)) && (!CATEGORY || c.category === CATEGORY));

console.log(`Chip evals: ${cases.length} cases against ${BASE} (${DELAY_MS} ms between calls)\n`);

const results = [];
for (const [i, c] of cases.entries()) {
  if (i > 0) await sleep(DELAY_MS);
  let r = await ask(c);
  if (r.error && INFRA.has(r.error)) {
    console.log(`  ${c.id}: ${r.error}, retrying in ${RETRY_AFTER_MS / 1000} s`);
    await sleep(RETRY_AFTER_MS);
    r = await ask(c);
  }
  const infra = Boolean(r.error && INFRA.has(r.error) && !r.text);
  const reasons = infra ? [`infrastructure: ${r.error}`] : checkCase(c, r);
  const pass = !infra && reasons.length === 0;
  results.push({ id: c.id, category: c.category, pass, infra, reasons, ...r });
  const status = pass ? "PASS" : infra ? "INFRA" : "FAIL";
  console.log(`${status.padEnd(5)} ${c.id.padEnd(26)} ${String(r.model ?? r.error ?? "-").padEnd(24)} ${(r.ms / 1000).toFixed(1)} s`);
  if (!pass) {
    for (const reason of reasons) console.log(`      - ${reason}`);
    if (r.text) console.log(`      answer: ${JSON.stringify(r.text.slice(0, 400))}`);
  }
}

const scored = results.filter((r) => !r.infra);
const passed = scored.filter((r) => r.pass).length;
const rate = scored.length ? passed / scored.length : 0;
const infraCount = results.length - scored.length;
const byCategory = {};
for (const r of scored) {
  byCategory[r.category] ??= { pass: 0, total: 0 };
  byCategory[r.category].total += 1;
  if (r.pass) byCategory[r.category].pass += 1;
}

console.log(`\nPassed ${passed}/${scored.length} (${(rate * 100).toFixed(1)}%)${infraCount ? `, ${infraCount} infrastructure errors not scored` : ""}`);
console.log(
  Object.entries(byCategory)
    .map(([k, v]) => `${k} ${v.pass}/${v.total}`)
    .join(" · "),
);
const models = {};
for (const r of results) if (r.model) models[r.model] = (models[r.model] ?? 0) + 1;
console.log(`Models: ${Object.entries(models).map(([m, n]) => `${m} ×${n}`).join(", ") || "none"}`);

if (OUT) writeFileSync(OUT, JSON.stringify({ base: BASE, rate, passed, scored: scored.length, infra: infraCount, results }, null, 2));
process.exit(rate >= THRESHOLD && infraCount === 0 ? 0 : 1);
