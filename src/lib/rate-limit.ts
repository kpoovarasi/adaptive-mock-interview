import "server-only";
import type { NextRequest } from "next/server";
import { ApiError } from "@/lib/api/errors";
import { positiveInt } from "@/lib/env";
import { metrics } from "@/lib/metrics";

/** Allows each key (a student or an address) `limit` requests per time window. */
export class RateLimiter {
  private windows = new Map<string, { count: number; endsAt: number }>();
  private nextCleanup = 0;

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
  ) {}

  /** Counts one request. Returns 0 if allowed, or the seconds to wait if not. */
  hit(key: string, now = Date.now()): number {
    this.removeExpired(now);
    const current = this.windows.get(key);
    if (!current || current.endsAt <= now) {
      this.windows.set(key, { count: 1, endsAt: now + this.windowMs });
      return 0;
    }
    if (current.count >= this.limit) return Math.ceil((current.endsAt - now) / 1000);
    current.count++;
    return 0;
  }

  get size() {
    return this.windows.size;
  }

  /** Forgets old keys once per window, so memory use does not keep growing. */
  private removeExpired(now: number) {
    if (now < this.nextCleanup) return;
    this.nextCleanup = now + this.windowMs;
    for (const [key, { endsAt }] of this.windows) {
      if (endsAt <= now) this.windows.delete(key);
    }
  }
}

const createLimits = () => ({
  // Routes that may call Gemini, per student. An interview needs far fewer.
  ai: new RateLimiter(positiveInt("RATE_LIMIT_AI_PER_MINUTE", 30), 60_000),
  // New interviews, per student.
  interview: new RateLimiter(positiveInt("RATE_LIMIT_INTERVIEWS_PER_MINUTE", 10), 60_000),
  // Sign-ups, per network address. High, because a whole college can share one.
  signup: new RateLimiter(positiveInt("RATE_LIMIT_SIGNUPS_PER_MINUTE", 600), 60_000),
});

// One set per process, even if Next.js loads this module more than once.
const globalForLimits = globalThis as unknown as {
  rateLimits?: ReturnType<typeof createLimits>;
};

/** Counts this request, and stops it with a 429 if the key is over its limit. */
export function enforceRateLimit(rule: keyof ReturnType<typeof createLimits>, key: string) {
  const limits = (globalForLimits.rateLimits ??= createLimits());
  const retryAfterSeconds = limits[rule].hit(key);
  if (retryAfterSeconds === 0) return;
  metrics.rateLimited(rule);
  throw new ApiError(
    429,
    "RATE_LIMITED",
    "You are sending requests too quickly. Please wait a moment and try again.",
    undefined,
    retryAfterSeconds,
  );
}

/**
 * The visitor's network address. Each proxy adds the address it saw to the end
 * of x-forwarded-for, and anything before that could be made up by the visitor.
 * So count back from the end by the number of proxies in front of the app.
 */
export function clientAddress(request: NextRequest): string {
  const addresses = request.headers.get("x-forwarded-for")?.split(",") ?? [];
  return addresses.at(-positiveInt("TRUSTED_PROXY_COUNT", 1))?.trim() || "unknown";
}
