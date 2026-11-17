import { describe, expect, it, vi } from 'vitest';
import { TtlCache } from '../../src/moodle/cache.js';

describe('TtlCache', () => {
  it('returns cached values until the TTL expires', async () => {
    let t = 0;
    const cache = new TtlCache<number>(300_000, () => t);
    const load = vi.fn().mockResolvedValueOnce(1).mockResolvedValueOnce(2);

    expect(await cache.getOrLoad('k', load)).toBe(1);
    t = 299_999;
    expect(await cache.getOrLoad('k', load)).toBe(1);
    t = 300_000;
    expect(await cache.getOrLoad('k', load)).toBe(2);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('shares a single in-flight load between concurrent callers', async () => {
    const cache = new TtlCache<string>(1000);
    const load = vi.fn(() => Promise.resolve('v'));
    const [a, b] = await Promise.all([cache.getOrLoad('k', load), cache.getOrLoad('k', load)]);
    expect([a, b]).toEqual(['v', 'v']);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('does not cache failures', async () => {
    const cache = new TtlCache<string>(1000);
    const load = vi.fn().mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce('ok');
    await expect(cache.getOrLoad('k', load)).rejects.toThrow('boom');
    expect(await cache.getOrLoad('k', load)).toBe('ok');
  });

  it('with TTL 0, never caches', async () => {
    const cache = new TtlCache<number>(0);
    const load = vi.fn(() => Promise.resolve(1));
    await cache.getOrLoad('k', load);
    await cache.getOrLoad('k', load);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('clear() empties the cache', async () => {
    const cache = new TtlCache<number>(1000);
    cache.set('k', 1);
    cache.clear();
    expect(cache.get('k')).toBeUndefined();
  });
});
