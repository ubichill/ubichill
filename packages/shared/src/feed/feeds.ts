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

/**
 * フィードの部品が指す 1 件（item は 1 から）。excludeHere なら今いるインスタンスを除いてから、limit 件に切って数える。
 * 無ければ null。
 */
export function pickFeedItem<T extends { id: string }>(
    items: readonly T[],
    options: { here: string | null; excludeHere: boolean; item: number; limit: number },
): T | null {
    const shown = (options.excludeHere ? items.filter((entry) => entry.id !== options.here) : items).slice(
        0,
        options.limit,
    );
    return shown[options.item - 1] ?? null;
}

/** 読む件数。今いる所を除くときは 1 件多く読む（除いた後も limit 件そろうように） */
export const feedReadCount = (limit: number, excludeHere: boolean): number => (excludeHere ? limit + 1 : limit);

/** 文に差し込める値（`{名前}`）と、エディタに出す説明 */
export const FEED_TEXT_FIELDS: { readonly [N in FeedName]: readonly { key: string; label: string }[] } = {
    'instances.lively': [
        { key: 'worldName', label: 'ワールドの名前' },
        { key: 'people', label: '今いる人数' },
        { key: 'capacity', label: '入れる人数の上限' },
    ],
};

/** 1 件の、文に差し込める値 */
export function feedItemValues<N extends FeedName>(name: N, item: FeedItem<N>): Record<string, string | number> {
    return Object.fromEntries(
        FEED_TEXT_FIELDS[name].flatMap(({ key }) => {
            const value = (item as unknown as Record<string, unknown>)[key];
            return typeof value === 'string' || typeof value === 'number' ? [[key, value]] : [];
        }),
    );
}

/** 1 件の画像（イメージの部品が描く。インスタンスならワールドのサムネイル） */
export function feedItemImage<N extends FeedName>(_name: N, item: FeedItem<N>): string | undefined {
    return item.thumbnail;
}
