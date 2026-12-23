import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createMetrics, Timings } from "@/lib/metrics";

describe("Timings", () => {
  it("calculates percentiles whatever the order", () => {
    const timings = new Timings();
    for (let n = 100; n >= 1; n--) timings.add(n);
    expect(timings.summary()).toEqual({ count: 100, p50: 50, p95: 95, p99: 99 });
  });

  it("uses only the newest timings but counts them all", () => {
    const timings = new Timings(3);
    for (const ms of [900, 900, 1, 2, 3]) timings.add(ms);
    expect(timings.summary()).toEqual({ count: 5, p50: 2, p95: 3, p99: 3 });
  });

  it("has no percentiles before the first timing", () => {
    expect(new Timings().summary()).toEqual({ count: 0, p50: null, p95: null, p99: null });
  });
});

describe("metrics", () => {
  it("groups requests by route and works out the error rate", () => {
    const metrics = createMetrics();
    metrics.request("POST", `/api/interviews/${randomUUID()}/answers`, 200, 10);
    metrics.request("POST", `/api/interviews/${randomUUID()}/answers`, 503, 30);
    metrics.request("GET", `/api/reports/anything`, 404, 5);
    metrics.request("POST", "/api/interviews", 429, 1);

    const { requests } = metrics.summary();
    expect(requests).toMatchObject({
      total: 4,
      serverErrorRate: 0.25, // a 404 or 429 is not a server error
      byStatus: { 200: 1, 404: 1, 429: 1, 503: 1 },
    });
    expect(Object.keys(requests.byRoute).sort()).toEqual([
      "GET /api/reports/[id]",
      "POST /api/interviews",
      "POST /api/interviews/[id]/answers",
    ]);
  });

  it("records AI calls, queries and blocked requests", () => {
    const metrics = createMetrics();
    metrics.aiCall("ok", 5, 1_000);
    metrics.aiCall("queue_busy", 30_000); // never reached Gemini, so it has no latency
    metrics.query(4);
    metrics.rateLimited("ai");
    expect(metrics.summary()).toMatchObject({
      ai: {
        outcomes: { ok: 1, queue_busy: 1 },
        latencyMs: { count: 1 },
        queueWaitMs: { count: 2, p99: 30_000 },
      },
      database: { queryLatencyMs: { count: 1, p50: 4 } },
      rateLimited: { ai: 1 },
    });
  });
});
