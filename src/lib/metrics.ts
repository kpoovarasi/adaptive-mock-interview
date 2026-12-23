import "server-only";
import { monitorEventLoopDelay } from "node:perf_hooks";

const round = (n: number) => Math.round(n * 10) / 10;

/** Timings in milliseconds. Keeps only the newest ones, so memory use is fixed. */
export class Timings {
  private recent: number[] = [];
  private count = 0;

  constructor(private readonly keep = 5_000) {}

  add(ms: number) {
    this.recent[this.count++ % this.keep] = ms;
  }

  /** p95 = 95% of the recent timings were this fast or faster. */
  summary() {
    const sorted = this.recent.toSorted((a, b) => a - b);
    const percentile = (p: number) =>
      sorted.length ? round(sorted[Math.ceil((p / 100) * sorted.length) - 1]) : null;
    return { count: this.count, p50: percentile(50), p95: percentile(95), p99: percentile(99) };
  }
}

class Counts {
  private values: Record<string, number> = {};
  add(name: string | number) {
    this.values[name] = (this.values[name] ?? 0) + 1;
  }
  summary() {
    return { ...this.values };
  }
}

export function createMetrics() {
  const startedAt = Date.now();
  // How late timers fire. High values mean the CPU is too busy to respond.
  const eventLoop = monitorEventLoopDelay({ resolution: 20 });
  eventLoop.enable();

  const all = new Timings();
  const routes = new Map<string, Timings>();
  const statuses = new Counts();
  let requests = 0;
  let serverErrors = 0;

  const aiCalls = new Timings();
  const aiQueueWait = new Timings();
  const aiOutcomes = new Counts();
  const queries = new Timings();
  const rateLimits = new Counts();

  return {
    request(method: string, path: string, status: number, ms: number) {
      // Group by route, not by ID, so there is a small fixed number of groups.
      const name = `${method} ${path.replace(/^(\/api\/(?:interviews|reports))\/[^/]+/, "$1/[id]")}`;
      if (!routes.has(name)) routes.set(name, new Timings(1_000));
      routes.get(name)!.add(ms);
      all.add(ms);
      statuses.add(status);
      requests++;
      if (status >= 500) serverErrors++;
    },

    /** `ms` is missing when the call never left the queue. */
    aiCall(outcome: string, queueMs: number, ms?: number) {
      aiOutcomes.add(outcome);
      aiQueueWait.add(queueMs);
      if (ms !== undefined) aiCalls.add(ms);
    },

    query: (ms: number) => queries.add(ms),
    rateLimited: (rule: string) => rateLimits.add(rule),

    summary() {
      const summary = {
        uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
        requests: {
          total: requests,
          serverErrorRate: requests ? serverErrors / requests : 0,
          byStatus: statuses.summary(),
          latencyMs: all.summary(),
          byRoute: Object.fromEntries([...routes].map(([name, t]) => [name, t.summary()])),
        },
        ai: {
          outcomes: aiOutcomes.summary(),
          latencyMs: aiCalls.summary(),
          queueWaitMs: aiQueueWait.summary(),
        },
        database: { queryLatencyMs: queries.summary() },
        rateLimited: rateLimits.summary(),
        process: {
          memoryMb: Math.round(process.memoryUsage.rss() / 1024 / 1024),
          // Since the last time metrics were read. The timer's own 20 ms is removed.
          eventLoopDelayP99Ms: round(Math.max(0, eventLoop.percentile(99) / 1e6 - 20)),
        },
      };
      eventLoop.reset();
      return summary;
    },
  };
}

// One set per process, even if Next.js loads this module more than once.
const globalForMetrics = globalThis as unknown as {
  metrics?: ReturnType<typeof createMetrics>;
};
export const metrics = (globalForMetrics.metrics ??= createMetrics());
