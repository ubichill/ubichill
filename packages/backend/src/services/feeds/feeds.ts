/**
 * フィード（本体が配る、ワールドから読める情報）を配る。設計は docs/design/feeds.md。
 * 今あるのは公開のフィードだけで、見る人によらない値なので、少しの間使い回す（にぎわいは数十秒で変わる）。
 */
import { FEEDS, type FeedItem, type FeedName, feedLimit, type Instance, livelyInstances } from '@ubichill/shared';

/** 同じフィードを作り直さない時間（作り終えてから） */
export const FEED_SERVE_CACHE_MS = 10_000;
/** 作れなかったことを覚える時間（その間は同じ失敗を返す） */
export const FEED_FAILURE_CACHE_MS = 3_000;

export interface FeedsDeps {
    /** ログインしていない人から見たインスタンスの一覧（canJoin はその人がそのまま入れるか） */
    publicInstances(): Promise<Instance[]>;
    now(): number;
}

export function createFeeds(deps: FeedsDeps) {
    // にぎわっているインスタンスは件数の上限まで一度に作り、件数で切って返す（件数ごとに一覧を引き直さない）。
    // 使い回す時間は作り終えたときから数える。失敗も少しの間覚え、DB が落ちている間に要求のたびに一覧を引かない
    const lively = {
        until: Number.NEGATIVE_INFINITY,
        items: null as Promise<FeedItem<'instances.lively'>[]> | null,
    };
    const readLively = (): Promise<FeedItem<'instances.lively'>[]> => {
        if (lively.items && deps.now() < lively.until) return lively.items;
        const items = deps
            .publicInstances()
            .then((instances) => livelyInstances(instances, FEEDS['instances.lively'].maxLimit));
        lively.items = items;
        // 作っている間は同じものを返す（同時の要求を 1 回にまとめる）
        lively.until = Number.POSITIVE_INFINITY;
        items.then(
            () => {
                if (lively.items === items) lively.until = deps.now() + FEED_SERVE_CACHE_MS;
            },
            () => {
                if (lively.items === items) lively.until = deps.now() + FEED_FAILURE_CACHE_MS;
            },
        );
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
