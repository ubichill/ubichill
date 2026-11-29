/**
 * フィード: 本体が配る、ワールド（本体の部品と mod）から読める情報。名前ごとに中身の形と、だれに見せてよい情報かを決める。
 * 公開のフィードは本体の部品も mod も読める。個人のフィードは本体の部品（自分の画面にだけ描く）だけが読める
 * （mod は読んだものを共有の状態・ほかの人・外へ流せるため）。設計は docs/design/feeds.md。
 */
import { FEED_NAMES, type FeedName, isFeedName } from '@ubichill/core-components';
import type { Instance } from '../schemas/instance.schema';

export { FEED_NAMES, type FeedName, isFeedName };

/** public はだれに見せてもよい情報、personal は見る人だけの情報 */
export type FeedScope = 'public' | 'personal';

/** にぎわっているインスタンス（`instances.lively`）の 1 件。見る人によらない公開の情報だけを持つ */
export interface LivelyInstance {
    /** インスタンスの ID（ポータルの行き先・`Ubi.portal.open` に渡す） */
    id: string;
    worldId: string;
    worldName: string;
    thumbnail?: string;
    /** 今いる人数 */
    people: number;
    /** 入れる人数の上限 */
    capacity: number;
}

/** フィードの名前 → 1 件の形 */
export interface FeedItems {
    'instances.lively': LivelyInstance;
}
export type FeedItem<N extends FeedName = FeedName> = FeedItems[N];

/** フィードごとの決まり。scope と、1 回に読める件数の上限 */
export const FEEDS: { readonly [N in FeedName]: { readonly scope: FeedScope; readonly maxLimit: number } } = {
    'instances.lively': { scope: 'public', maxLimit: 20 },
};

/** 件数を書かなかったときの数 */
export const FEED_DEFAULT_LIMIT = 5;

/** 読む件数（1〜上限。書いていない・壊れた値は既定） */
export function feedLimit(name: FeedName, limit: number | undefined): number {
    const max = FEEDS[name].maxLimit;
    if (limit === undefined || !Number.isFinite(limit)) return Math.min(FEED_DEFAULT_LIMIT, max);
    return Math.min(max, Math.max(1, Math.floor(limit)));
}

/** mod が読めるフィードか（公開のものだけ） */
export const modCanReadFeed = (name: FeedName): boolean => FEEDS[name].scope === 'public';

/** 「にぎわっている」とみなす人数（1 人のインスタンスは入れない） */
export const LIVELY_MIN_PEOPLE = 2;

/**
 * にぎわっているインスタンス: だれでもそのまま入れて（パブリック・満員でない）、2 人以上いるものを人数の多い順に。
 * 同じ人数なら新しく作った方を先にする（同じ順で並び続け、ポータルの行き先がちらつかない）。
 * instances はログインしていない人から見た一覧。canJoin はその人が入れるかで、ログインしていない人は
 * どこにも入れない（false）ので見ない。プライベートのワールドのインスタンスは入れない（ポータルの行き先にできない）。
 */
export function livelyInstances(instances: readonly Instance[], limit: number): LivelyInstance[] {
    return instances
        .filter(
            (instance) =>
                instance.status === 'active' &&
                instance.access.type === 'public' &&
                instance.world.visibility !== 'private' &&
                !instance.remote &&
                instance.stats.currentUsers >= LIVELY_MIN_PEOPLE &&
                instance.stats.currentUsers < instance.stats.maxUsers,
        )
        .toSorted(
            (a, b) =>
                b.stats.currentUsers - a.stats.currentUsers ||
                b.createdAt.localeCompare(a.createdAt) ||
                a.id.localeCompare(b.id),
        )
        .slice(0, limit)
        .map((instance) => ({
            id: instance.id,
            worldId: instance.world.id,
            worldName: instance.world.displayName,
            ...(instance.world.thumbnail ? { thumbnail: instance.world.thumbnail } : {}),
            people: instance.stats.currentUsers,
            capacity: instance.stats.maxUsers,
        }));
}

/** フィードの先頭のうち、今いるインスタンスでないもの（ポータルの行き先） */
export function firstElsewhere<T extends { id: string }>(
    items: readonly T[],
    currentInstanceId: string | null,
): T | null {
    return items.find((item) => item.id !== currentInstanceId) ?? null;
}
