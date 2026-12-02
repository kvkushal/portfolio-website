/**
 * Sliding-window request limiter, kept in memory per server instance. It backs
 * up the Vercel WAF rule on /api/chat (which sees every instance): a warm
 * instance still refuses one client that floods it, and the free-tier Gemini
 * quota lasts longer.
 */
export interface Limiter {
  /** Records a request for `key` and says whether it is allowed. */
  take(key: string, now?: number): { ok: true } | { ok: false; retryAfterS: number };
}

export function createLimiter({
  limit,
  windowMs,
  maxKeys = 5_000,
}: {
  limit: number;
  windowMs: number;
  maxKeys?: number;
}): Limiter {
  const hits = new Map<string, number[]>();

  return {
    take(key, now = Date.now()) {
      const since = now - windowMs;
      const recent = (hits.get(key) ?? []).filter((t) => t > since);
      if (recent.length >= limit) {
        hits.set(key, recent);
        return { ok: false, retryAfterS: Math.max(1, Math.ceil((recent[0] + windowMs - now) / 1000)) };
      }
      recent.push(now);
      // Re-insert so the Map's order tracks recent use, then drop the oldest keys.
      hits.delete(key);
      hits.set(key, recent);
      while (hits.size > maxKeys) {
        const oldest = hits.keys().next().value;
        if (oldest === undefined) break;
        hits.delete(oldest);
      }
      return { ok: true };
    },
  };
}

/** The client address as Vercel reports it, or "local" in development. */
export function clientKey(headers: Headers): string {
  const real = headers.get("x-real-ip")?.trim();
  if (real) return real;
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || "local";
}
