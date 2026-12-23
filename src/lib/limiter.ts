/** Thrown when there is no room, or no free slot in time. */
export class LimiterBusyError extends Error {}

/**
 * Lets at most `maxActive` tasks run at once. Extra tasks wait in line, and the
 * line itself is limited so a traffic spike cannot use up all the memory.
 */
export class Limiter {
  private active = 0;
  private waiting: (() => void)[] = [];

  constructor(
    private readonly maxActive: number,
    private readonly maxWaiting: number,
  ) {}

  async run<T>(task: () => Promise<T>, maxWaitMs: number): Promise<T> {
    await this.acquire(maxWaitMs);
    try {
      return await task();
    } finally {
      // Hand the slot to the next in line, or free it if nobody is waiting.
      const next = this.waiting.shift();
      if (next) next();
      else this.active--;
    }
  }

  get stats() {
    return {
      active: this.active,
      waiting: this.waiting.length,
      maxActive: this.maxActive,
      maxWaiting: this.maxWaiting,
    };
  }

  private acquire(maxWaitMs: number): Promise<void> {
    if (this.active < this.maxActive) {
      this.active++;
      return Promise.resolve();
    }
    if (this.waiting.length >= this.maxWaiting) {
      return Promise.reject(new LimiterBusyError("queue full"));
    }
    return new Promise((resolve, reject) => {
      const start = () => {
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(() => {
        this.waiting = this.waiting.filter((w) => w !== start);
        reject(new LimiterBusyError("waited too long"));
      }, maxWaitMs);
      this.waiting.push(start);
    });
  }
}
