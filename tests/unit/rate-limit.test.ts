import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { clientAddress, RateLimiter } from "@/lib/rate-limit";

describe("RateLimiter", () => {
  it("allows the limit, then says how long to wait, then starts again", () => {
    const limiter = new RateLimiter(2, 60_000);
    expect(limiter.hit("a", 1_000)).toBe(0);
    expect(limiter.hit("a", 2_000)).toBe(0);
    expect(limiter.hit("a", 21_000)).toBe(40);
    expect(limiter.hit("a", 60_999)).toBe(1); // never 0 while blocked
    expect(limiter.hit("a", 61_000)).toBe(0);
  });

  it("counts each key separately", () => {
    const limiter = new RateLimiter(1, 60_000);
    expect(limiter.hit("a", 0)).toBe(0);
    expect(limiter.hit("a", 0)).toBeGreaterThan(0);
    expect(limiter.hit("b", 0)).toBe(0);
  });

  it("forgets expired keys", () => {
    const limiter = new RateLimiter(1, 1_000);
    for (let n = 0; n < 500; n++) limiter.hit(`student-${n}`, 0);
    expect(limiter.size).toBe(500);
    limiter.hit("later", 2_000);
    expect(limiter.size).toBe(1);
  });
});

describe("clientAddress", () => {
  afterEach(() => vi.unstubAllEnvs());
  const address = (forwarded?: string) =>
    clientAddress(
      new NextRequest("http://localhost/", {
        headers: forwarded ? { "x-forwarded-for": forwarded } : {},
      }),
    );

  it("ignores addresses the visitor made up", () => {
    expect(address("1.1.1.1, 203.0.113.9")).toBe("203.0.113.9");
    vi.stubEnv("TRUSTED_PROXY_COUNT", "2");
    expect(address("1.1.1.1, 203.0.113.9, 10.0.0.1")).toBe("203.0.113.9");
  });

  it("still works without a usable header", () => {
    expect(address()).toBe("unknown");
    vi.stubEnv("TRUSTED_PROXY_COUNT", "3");
    expect(address("203.0.113.9")).toBe("unknown");
  });
});
