export interface Clock {
  now(): number;
  sleep(ms: number): Promise<void>;
}

export const systemClock: Clock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

/**
 * Sliding-window limiter: at most `maxRequests` calls to acquire() resolve in any
 * `windowMs` period. Callers are served in the order they asked.
 */
export class RateLimiter {
  private readonly started: number[] = [];
  private queue: Promise<void> = Promise.resolve();

  constructor(
    private readonly maxRequests = 10,
    private readonly windowMs = 1000,
    private readonly clock: Clock = systemClock,
  ) {
    if (maxRequests < 1) throw new Error("maxRequests must be at least 1");
  }

  acquire(): Promise<void> {
    const turn = this.queue.then(() => this.waitForSlot());
    this.queue = turn.catch(() => undefined);
    return turn;
  }

  private async waitForSlot(): Promise<void> {
    for (;;) {
      const now = this.clock.now();
      while (this.started.length > 0 && now - this.started[0]! >= this.windowMs) {
        this.started.shift();
      }
      if (this.started.length < this.maxRequests) {
        this.started.push(now);
        return;
      }
      await this.clock.sleep(this.windowMs - (now - this.started[0]!));
    }
  }
}
