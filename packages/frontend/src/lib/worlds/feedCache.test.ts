import { describe, expect, it, vi } from 'vitest';
import { createCachedFeedReader, FEED_CACHE_MS } from './feedCache';

describe('createCachedFeedReader', () => {
    it('同じフィード・件数は、少しの間 1 回の読み込みにまとめる（同時の読み込みも）', async () => {
        const fetcher = vi.fn(async () => [{ id: 'a' }]);
        const clock = { now: 1000 };
        const read = createCachedFeedReader(fetcher, () => clock.now);
        const [a, b] = await Promise.all([read('instances.lively', 5), read('instances.lively', 5)]);
        expect(a).toEqual([{ id: 'a' }]);
        expect(b).toBe(a);
        clock.now += FEED_CACHE_MS - 1;
        await read('instances.lively', 5);
        expect(fetcher).toHaveBeenCalledTimes(1);
        clock.now += 1;
        await read('instances.lively', 5);
        expect(fetcher).toHaveBeenCalledTimes(2);
    });

    it('件数が違えば別に読む', async () => {
        const fetcher = vi.fn(async () => []);
        const read = createCachedFeedReader(fetcher, () => 0);
        await read('instances.lively', 1);
        await read('instances.lively', 3);
        expect(fetcher).toHaveBeenCalledTimes(2);
    });

    it('失敗は覚えず、次の読み込みでもう一度読む', async () => {
        const fetcher = vi
            .fn()
            .mockRejectedValueOnce(new Error('down'))
            .mockResolvedValueOnce([{ id: 'b' }]);
        const read = createCachedFeedReader(fetcher, () => 0);
        await expect(read('instances.lively', 5)).rejects.toThrow('down');
        await expect(read('instances.lively', 5)).resolves.toEqual([{ id: 'b' }]);
    });
});
