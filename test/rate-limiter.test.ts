import { describe, expect, it } from "vitest";
import { RateLimiter, type Clock } from "../src/rate-limiter.js";

/** A clock where sleeping just moves time forward, so tests run instantly. */
function fakeClock(): Clock & { time: number } {
  const clock = {
    time: 0,
    now: () => clock.time,
    sleep: async (ms: number) => {
      clock.time += ms;
    },
  };
  return clock;
}

describe("RateLimiter", () => {
  it("never lets more than 10 requests start in any one-second window", async () => {
    const clock = fakeClock();
    const limiter = new RateLimiter(10, 1000, clock);
    const startTimes: number[] = [];

    await Promise.all(
      Array.from({ length: 35 }, () => limiter.acquire().then(() => startTimes.push(clock.now()))),
    );

    expect(startTimes).toHaveLength(35);
    for (const t of startTimes) {
      const inWindow = startTimes.filter((s) => s >= t && s < t + 1000).length;
      expect(inWindow).toBeLessThanOrEqual(10);
    }
    // 35 requests at 10/s need three full waits.
    expect(clock.now()).toBe(3000);
  });

  it("does not wait while under the limit", async () => {
    const clock = fakeClock();
    const limiter = new RateLimiter(10, 1000, clock);
    for (let i = 0; i < 10; i++) await limiter.acquire();
    expect(clock.now()).toBe(0);
  });

  it("rejects a limit below one", () => {
    expect(() => new RateLimiter(0)).toThrow();
  });
});
