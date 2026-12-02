import { describe, expect, it } from "vitest";
import { clientKey, createLimiter } from "./limiter";

describe("createLimiter", () => {
  it("allows up to the limit inside the window, then refuses with a retry time", () => {
    const limiter = createLimiter({ limit: 3, windowMs: 60_000 });
    expect(limiter.take("a", 0).ok).toBe(true);
    expect(limiter.take("a", 1_000).ok).toBe(true);
    expect(limiter.take("a", 2_000).ok).toBe(true);
    expect(limiter.take("a", 3_000)).toEqual({ ok: false, retryAfterS: 57 });
    expect(limiter.take("b", 3_000).ok).toBe(true);
  });

  it("frees slots as old requests leave the window", () => {
    const limiter = createLimiter({ limit: 2, windowMs: 10_000 });
    limiter.take("a", 0);
    limiter.take("a", 5_000);
    expect(limiter.take("a", 9_000).ok).toBe(false);
    expect(limiter.take("a", 10_001).ok).toBe(true);
  });

  it("forgets the least recently seen clients past maxKeys", () => {
    const limiter = createLimiter({ limit: 1, windowMs: 60_000, maxKeys: 2 });
    limiter.take("a", 0);
    limiter.take("b", 1);
    limiter.take("c", 2);
    // "a" was dropped, so it starts fresh.
    expect(limiter.take("a", 3).ok).toBe(true);
    expect(limiter.take("c", 4).ok).toBe(false);
  });
});

describe("clientKey", () => {
  it("prefers x-real-ip, then the first x-forwarded-for entry", () => {
    expect(clientKey(new Headers({ "x-real-ip": "203.0.113.7", "x-forwarded-for": "198.51.100.1" }))).toBe(
      "203.0.113.7",
    );
    expect(clientKey(new Headers({ "x-forwarded-for": "198.51.100.1, 10.0.0.1" }))).toBe("198.51.100.1");
    expect(clientKey(new Headers())).toBe("local");
  });
});
