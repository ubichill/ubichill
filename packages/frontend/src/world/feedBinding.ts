/**
 * 本体の部品（UI・テキスト・イメージ・ポータル）が、指したフィードの部品（`core:feed`）の何件目かを読む。
 * フィードの部品は描かず、見る人ごとに読む（個人のフィードも見る人の画面にだけ出る）。設計は docs/design/feeds.md。
 */
import {
    CORE_COMPONENT_TYPES,
    effectiveFeedLimit,
    type FeedData,
    FeedDataSchema,
    isFeedName,
    readCoreData,
} from '@ubichill/core-components';
import { useWorld } from '@ubichill/react';
import { type ComponentInstance, type FeedItem, type FeedName, feedReadCount, pickFeedItem } from '@ubichill/shared';
import { createContext, useContext } from 'react';
import { useCurrentInstanceId, useFeed } from './feedContext';

type Part = Pick<ComponentInstance, 'id' | 'type' | 'data' | 'entityId'>;

/**
 * フィードを指した部品の描き方。live は部屋（今の値）、edit はエディタ（件が無ければ見本を薄く出す）、
 * capture は「画面から撮る」（今の値を描かない。ほかのワールドのその時の名前をサムネイルに残さない）。
 */
export type FeedViewMode = 'live' | 'edit' | 'capture';

const FeedViewModeContext = createContext<FeedViewMode>('live');

export const FeedViewModeProvider = FeedViewModeContext.Provider;

/** 指した Entity のフィードの部品の設定。その Entity にフィードの部品が無い・読めなければ null */
export function feedSourceOf(parts: Iterable<Part>, source: string): FeedData | null {
    for (const part of parts) {
        if (part.type !== CORE_COMPONENT_TYPES.feed || (part.entityId ?? part.id) !== source) continue;
        const parsed = readCoreData(FeedDataSchema, part.data ?? {});
        if (parsed.success) return parsed.data;
    }
    return null;
}

/** エディタで、まだ件が無いときに置き場所と見た目を決めるための見本 */
export const FEED_SAMPLES: { readonly [N in FeedName]: FeedItem<N> } = {
    'instances.lively': { id: '', worldId: '', worldName: 'ワールドの名前', people: 3, capacity: 20 },
};

export type FeedBinding =
    /** フィードを指していない（いつもの部品） */
    | { kind: 'none' }
    /** まだ読めていない・読む口が無い・撮るとき（UI・テキスト・イメージは描かず、ポータルはふつうに出して押せない） */
    | { kind: 'pending' }
    /** 読んだが指した件が無い・指した部品が無い・知らないフィード・読む件数を超える（描かない。ポータルは world へ） */
    | { kind: 'missing' }
    /** sample はエディタの見本（まだ件が無い） */
    | { kind: 'item'; feed: FeedName; item: FeedItem; sample: boolean };

/** フィードの部品の設定のうち、この版で読めるもの（知らないフィードは null） */
const readableSource = (config: FeedData | null): (FeedData & { feed: FeedName }) | null =>
    config && isFeedName(config.feed) ? { ...config, feed: config.feed } : null;

/** 部品の `source`・`item` から、見せる 1 件を決める（純粋） */
export function feedBindingOf(
    binding: { source: string; item: number },
    config: FeedData | null,
    items: readonly FeedItem[] | null,
    options: { here: string | null; mode: FeedViewMode },
): FeedBinding {
    if (!binding.source) return { kind: 'none' };
    const source = readableSource(config);
    const limit = source ? effectiveFeedLimit(source.limit) : 0;
    // 指した件が読む件数の外なら、部屋では一度も出ないので、エディタでも見本を出さない（作者に問題として知らせる）
    if (!source || binding.item > limit) return { kind: 'missing' };
    if (options.mode === 'capture') return { kind: 'pending' };
    const sample = { kind: 'item', feed: source.feed, item: FEED_SAMPLES[source.feed], sample: true } as const;
    if (!items) return options.mode === 'edit' ? sample : { kind: 'pending' };
    const picked = pickFeedItem(items, {
        here: options.here,
        excludeHere: source.excludeHere,
        item: binding.item,
        limit,
    });
    if (picked) return { kind: 'item', feed: source.feed, item: picked, sample: false };
    return options.mode === 'edit' ? sample : { kind: 'missing' };
}

/** フィードの部品の設定で読む（今いる所を除くときは 1 件多く） */
export function useFeedOf(config: FeedData | null): FeedItem[] | null {
    const source = readableSource(config);
    const limit = source ? effectiveFeedLimit(source.limit) : 1;
    return useFeed(source?.feed ?? null, feedReadCount(limit, source?.excludeHere ?? false));
}

export function useFeedBinding(binding: { source: string; item: number }): FeedBinding {
    const { entities } = useWorld();
    const mode = useContext(FeedViewModeContext);
    const here = useCurrentInstanceId();
    const config = binding.source ? feedSourceOf(entities.values(), binding.source) : null;
    const items = useFeedOf(mode === 'capture' ? null : config);
    return feedBindingOf(binding, config, items, { here, mode });
}

/** 見せている件（本物の件だけ。見本・読み込み中は null）。押したときに、見せている所へ移すのに使う */
export const shownItem = (binding: FeedBinding): FeedItem | null =>
    binding.kind === 'item' && !binding.sample ? binding.item : null;
