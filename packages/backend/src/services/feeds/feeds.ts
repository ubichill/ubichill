/**
 * フィード（本体が配る、ワールドから読める情報）を配る。設計は docs/design/feeds.md。
 * 今あるのは公開のフィードだけで、見る人によらない値なので、少しの間使い回す（にぎわいは数十秒で変わる）。
 */
import { FEEDS, type FeedItem, type FeedName, feedLimit, type Instance, livelyInstances } from '@ubichill/shared';

/** 同じフィードを作り直さない時間 */
export const FEED_SERVE_CACHE_MS = 10_000;

export interface FeedsDeps {
    /** ログインしていない人から見たインスタンスの一覧（canJoin はその人がそのまま入れるか） */
    publicInstances(): Promise<Instance[]>;
    now(): number;
}

export function createFeeds(deps: FeedsDeps) {
    // にぎわっているインスタンスは件数の上限まで一度に作り、件数で切って返す（件数ごとに一覧を引き直さない）
    const lively = { at: Number.NEGATIVE_INFINITY, items: null as Promise<FeedItem<'instances.lively'>[]> | null };
    const readLively = (): Promise<FeedItem<'instances.lively'>[]> => {
        if (lively.items && deps.now() - lively.at < FEED_SERVE_CACHE_MS) return lively.items;
        const items = deps
            .publicInstances()
            .then((instances) => livelyInstances(instances, FEEDS['instances.lively'].maxLimit));
        lively.at = deps.now();
        lively.items = items;
        // 失敗は覚えない（次の要求で引き直す）
        items.catch(() => {
            if (lively.items === items) lively.items = null;
        });
        return items;
    };

    return {
        /** フィードを読む（件数は 1〜上限に収める） */
        async read<N extends FeedName>(name: N, limit: number | undefined): Promise<FeedItem<N>[]> {
            const count = feedLimit(name, limit);
            switch (name) {
                case 'instances.lively':
                    return (await readLively()).slice(0, count) as FeedItem<N>[];
            }
            return [];
        },
    };
}

export type Feeds = ReturnType<typeof createFeeds>;
