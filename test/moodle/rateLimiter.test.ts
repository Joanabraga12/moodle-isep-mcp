import { describe, expect, it } from 'vitest';
import { TokenBucket } from '../../src/moodle/rateLimiter.js';

/** Fake clock: sleep() advances time instantly and records the waits. */
function fakeClock() {
  let t = 0;
  const waits: number[] = [];
  return {
    now: () => t,
    sleep: (ms: number) => {
      waits.push(ms);
      t += ms;
      return Promise.resolve();
    },
    advance: (ms: number) => {
      t += ms;
    },
    waits,
  };
}

describe('TokenBucket', () => {
  it('allows a burst up to capacity, then paces at the configured rate', async () => {
    const clock = fakeClock();
    const bucket = new TokenBucket({ ratePerSecond: 2, ...clock });
    const stamps: number[] = [];
    for (let i = 0; i < 5; i++) {
      await bucket.acquire();
      stamps.push(clock.now());
    }
    expect(stamps).toEqual([0, 0, 500, 1000, 1500]);
  });

  it('refills over idle time but never above capacity', async () => {
    const clock = fakeClock();
    const bucket = new TokenBucket({ ratePerSecond: 2, ...clock });
    await bucket.acquire();
    await bucket.acquire();
    clock.advance(10_000);
    await bucket.acquire();
    await bucket.acquire();
    expect(clock.waits).toEqual([]);
    await bucket.acquire();
    expect(clock.waits).toEqual([500]);
  });

  it('serves concurrent waiters in order', async () => {
    const clock = fakeClock();
    const bucket = new TokenBucket({ ratePerSecond: 1, ...clock });
    const order: number[] = [];
    await Promise.all([1, 2, 3].map((n) => bucket.acquire().then(() => order.push(n))));
    expect(order).toEqual([1, 2, 3]);
    expect(clock.now()).toBe(2000);
  });

  it('supports fractional rates', async () => {
    const clock = fakeClock();
    const bucket = new TokenBucket({ ratePerSecond: 0.5, ...clock });
    await bucket.acquire();
    await bucket.acquire();
    expect(clock.now()).toBe(2000);
  });

  it('rejects a non-positive rate', () => {
    expect(() => new TokenBucket({ ratePerSecond: 0 })).toThrow(RangeError);
  });
});
