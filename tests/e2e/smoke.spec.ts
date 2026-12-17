import { expect, test } from "@playwright/test";

const SLUGS = [
  "halo",
  "g2p",
  "detectai",
  "scamshield",
  "aadhaar-nexus",
  "hls-monitor",
  "plantasticcare",
  "f1-race-predictor",
] as const;

test.describe("pages", () => {
  test("home renders the name and every chapter (lite tier)", async ({ page }) => {
    await page.goto("/?tier=lite");
    await expect(page.getByRole("heading", { level: 1, name: "Kushal KV" })).toBeVisible();
    for (const id of ["hero", ...SLUGS, "experience", "radio"]) {
      await expect(page.locator(`#chapter-${id}`)).toHaveCount(1);
    }
    // English only: no Devanagari spelling of the name anywhere in the hero.
    await expect(page.locator("#chapter-hero")).not.toContainText("कुशल");
  });

  for (const slug of SLUGS) {
    test(`/work/${slug} renders with a title and no role line`, async ({ page }) => {
      const res = await page.goto(`/work/${slug}`);
      expect(res?.status()).toBe(200);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      const main = page.locator("main");
      await expect(main).not.toContainText("What Kushal built");
      // Kushal's 2026-12-02 calls: no guide named, no limitations or next-steps sections.
      await expect(main).not.toContainText("Sindhu");
      await expect(page.getByRole("heading", { name: /^(Limitations|Next steps)$/ })).toHaveCount(0);
    });
  }

  test("home shows no CGPA, no guide and no graduation year", async ({ page }) => {
    await page.goto("/?tier=lite");
    await expect(page.locator("#chapter-about")).toBeVisible();
    await expect(page.locator("main")).not.toContainText("CGPA");
    await expect(page.locator("main")).not.toContainText("Sindhu");
    await expect(page.locator("main")).not.toContainText("2027");
  });

  test("hero shows the designation and the resume", async ({ page }) => {
    await page.goto("/?tier=lite");
    const hero = page.locator("#chapter-hero");
    await expect(hero.getByText("Software engineer · ML and backends")).toBeVisible();
    await expect(hero.getByRole("link", { name: /Resume/ })).toHaveAttribute("href", "/resume/Kushal_KV_Resume.pdf");
  });

  test("lab renders its tools", async ({ page }) => {
    await page.goto("/lab");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.locator("main")).toContainText("369.66");
  });

  test("unknown URL returns 404", async ({ page }) => {
    const res = await page.goto("/no-such-page");
    expect(res?.status()).toBe(404);
  });

  test("resume PDF is served", async ({ request }) => {
    const res = await request.get("/resume/Kushal_KV_Resume.pdf");
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toContain("pdf");
  });
});

test.describe("chat endpoint", () => {
  test("rejects GET", async ({ request }) => {
    const res = await request.get("/api/chat");
    expect([404, 405]).toContain(res.status());
  });

  test("rejects a malformed body without echoing it", async ({ request }) => {
    const res = await request.post("/api/chat", { data: { messages: "<script>alert(1)</script>" } });
    expect(res.status()).toBe(400);
    expect(await res.text()).not.toContain("<script>");
  });

  test("rejects an oversized message", async ({ request }) => {
    const res = await request.post("/api/chat", {
      data: { messages: [{ role: "user", text: "x".repeat(5000) }], mode: "recruiter", chapter: "hero" },
    });
    expect(res.status()).toBe(400);
  });
});

test.describe("interactions", () => {
  test("Chip opens the team radio and Escape closes it", async ({ page }) => {
    await page.goto("/?tier=lite");
    const chip = page.getByRole("button", { name: /Chip answers questions/ });
    await chip.waitFor(); // the dock renders once the client has hydrated
    await chip.click();
    const radio = page.getByRole("dialog", { name: /radio/i });
    await expect(radio).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(radio).toBeHidden();
    await expect(chip).toBeFocused();
  });

  test("command palette opens with Ctrl+K and answers ping kushal", async ({ page }, info) => {
    test.skip(info.project.name === "iphone" || info.project.name === "pixel", "keyboard shortcut is a desktop feature");
    await page.goto("/?tier=lite");
    await page.getByRole("button", { name: /Chip answers questions/ }).waitFor(); // hydrated
    await page.keyboard.press("ControlOrMeta+k");
    const input = page.getByRole("combobox", { name: /Jump to a chapter or type a command/ });
    await expect(input).toBeVisible();
    await input.fill("ping kushal");
    await page.keyboard.press("Enter");
    // The ping keeps printing replies; check the first one.
    await expect(page.getByText(/icmp_seq=1 time=369\.7 ms/)).toBeVisible();
  });
});

test.describe("site header", () => {
  test("shows the sections and opens the projects menu", async ({ page }, info) => {
    test.skip(info.project.name === "iphone" || info.project.name === "pixel", "the desktop header; phones use the menu");
    await page.goto("/?tier=lite");
    await page.getByRole("button", { name: /Chip answers questions/ }).waitFor(); // hydrated
    const nav = page.getByRole("navigation", { name: "Sections" }).first();
    await expect(nav.getByRole("link", { name: "Experience" })).toBeVisible();
    await nav.getByRole("button", { name: /^Projects/ }).click();
    await expect(nav.getByRole("link", { name: /^HALO/ })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(nav.getByRole("link", { name: /^HALO/ })).toBeHidden();
  });

  test("phone menu lists the sections", async ({ page }, info) => {
    test.skip(info.project.name !== "iphone" && info.project.name !== "pixel", "phones only");
    await page.goto("/?tier=lite");
    await page.getByRole("button", { name: /Chip answers questions/ }).waitFor();
    await page.getByRole("button", { name: "Menu" }).click();
    await expect(page.getByRole("link", { name: "Experience" }).last()).toBeVisible();
  });
});

test.describe("security headers", () => {
  test("home sends the hardening headers", async ({ request }) => {
    const res = await request.get("/");
    const h = res.headers();
    expect(h["x-content-type-options"]).toBe("nosniff");
    expect(h["x-frame-options"]).toBe("DENY");
    expect(h["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    expect(h["permissions-policy"]).toContain("camera=()");
    expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(h["x-powered-by"]).toBeUndefined();
  });
});
