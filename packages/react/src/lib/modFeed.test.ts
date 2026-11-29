import { type FeedItem, UbiErrorCode } from '@ubichill/shared';
import { describe, expect, it, vi } from 'vitest';
import { createModFeed, type ReadFeed } from './modFeed';

const item = (id: string): FeedItem => ({ id, worldId: `w-${id}`, worldName: id, people: 2, capacity: 10 });

describe('createModFeed', () => {
    it('読む口に名前と件数を渡し、写しを返す（使い回している結果を mod 側で書き換えさせない）', async () => {
        const shared = [item('a'), item('b')];
        const readFeed = vi.fn(async () => shared) as unknown as ReadFeed;
        const result = await createModFeed(readFeed)('instances.lively', 5);
        expect(readFeed).toHaveBeenCalledWith('instances.lively', 5);
        expect(result).toEqual(shared);
        expect(result).not.toBe(shared);
    });

    it('読む口が件数より多く返しても limit で切る', async () => {
        const readFeed = (async () => [item('a'), item('b'), item('c')]) as unknown as ReadFeed;
        expect((await createModFeed(readFeed)('instances.lively', 2)).map((x) => x.id)).toEqual(['a', 'b']);
    });

    it('読む口が無い画面では FEED_UNAVAILABLE', async () => {
        await expect(createModFeed(null)('instances.lively', 5)).rejects.toMatchObject({
            code: UbiErrorCode.FEED_UNAVAILABLE,
        });
    });

    it('読めなかったら FEED_READ_FAILED にし、読む口の失敗の中身（URL など）は mod に渡さない', async () => {
        const readFeed = (async () => {
            throw new Error('https://internal.example/api/v1/feeds 500');
        }) as unknown as ReadFeed;
        const failure = await createModFeed(readFeed)('instances.lively', 5).catch((error: unknown) => error);
        expect(failure).toMatchObject({ code: UbiErrorCode.FEED_READ_FAILED });
        expect((failure as Error).message).not.toContain('internal.example');
    });
});
