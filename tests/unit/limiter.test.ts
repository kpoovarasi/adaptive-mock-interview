import { setTimeout as sleep } from "node:timers/promises";
import { describe, expect, it } from "vitest";
import { Limiter, LimiterBusyError } from "@/lib/limiter";

describe("Limiter", () => {
  it("never runs more than the maximum at once, and finishes everything", async () => {
    const limiter = new Limiter(3, 100);
    let active = 0;
    let peak = 0;
    const task = async () => {
      peak = Math.max(peak, ++active);
      await sleep(5);
      active--;
      return 1;
    };
    const results = await Promise.all(Array.from({ length: 30 }, () => limiter.run(task, 5_000)));
    expect(results).toHaveLength(30);
    expect(peak).toBe(3);
  });

  it("rejects when the queue is full or the wait is too long, then recovers", async () => {
    const limiter = new Limiter(1, 1);
    const running = limiter.run(() => sleep(100), 1_000);
    const waiting = limiter.run(async () => "never runs", 20);
    expect(limiter.stats).toMatchObject({ active: 1, waiting: 1 });
    await expect(limiter.run(async () => 1, 1_000)).rejects.toThrow(LimiterBusyError);
    await expect(waiting).rejects.toThrow(LimiterBusyError);
    await running;
    expect(limiter.stats).toMatchObject({ active: 0, waiting: 0 });
    expect(await limiter.run(async () => "ok", 1_000)).toBe("ok");
  });

  it("frees the slot when a task fails", async () => {
    const limiter = new Limiter(1, 1);
    await expect(limiter.run(() => Promise.reject(new Error("x")), 1_000)).rejects.toThrow("x");
    expect(await limiter.run(async () => "ok", 1_000)).toBe("ok");
  });
});
