/** フィードを読んだ結果を少しの間使い回す（API を呼ばない純粋な部分。呼ぶのは feedsApi.ts） */
import type { FeedName } from '@ubichill/shared';
import type { FeedReader } from '@/world/feedContext';

/** 同じフィードを読み直さない時間（ポータルと mod が同じフィードを読むことが多い） */
export const FEED_CACHE_MS = 10_000;

type Fetcher = (name: FeedName, limit: number) => Promise<unknown[]>;

/** 読んだ結果を少しの間使い回す読む口。同時に来た読み込みも 1 回にまとめる。失敗は覚えない */
export function createCachedFeedReader(fetcher: Fetcher, now: () => number = Date.now): FeedReader {
    const cache = new Map<string, { at: number; items: Promise<unknown[]> }>();
    const read = (name: FeedName, limit: number): Promise<unknown[]> => {
        const key = `${name}:${limit}`;
        const hit = cache.get(key);
        if (hit && now() - hit.at < FEED_CACHE_MS) return hit.items;
        const items = fetcher(name, limit);
        cache.set(key, { at: now(), items });
        items.catch(() => {
            if (cache.get(key)?.items === items) cache.delete(key);
        });
        return items;
    };
    return read as FeedReader;
}
