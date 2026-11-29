/**
 * 本体の部品（UI・テキスト・イメージ・ポータル）が、指したフィードの部品（`core:feed`）の何件目かを読む。
 * フィードの部品は描かず、見る人ごとに読む（個人のフィードも見る人の画面にだけ出る）。設計は docs/design/feeds.md。
 */
import { CORE_COMPONENT_TYPES, type FeedData, FeedDataSchema, readCoreData } from '@ubichill/core-components';
import { useWorld } from '@ubichill/react';
import { type ComponentInstance, type FeedItem, type FeedName, pickFeedItem } from '@ubichill/shared';
import { useEditorPreview } from './editorPreview';
import { useCurrentInstanceId, useFeed } from './feedContext';

type Part = Pick<ComponentInstance, 'id' | 'type' | 'data' | 'entityId'>;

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
    /** 指した件が無い・まだ読めていない・読む口が無い（描かない） */
    | { kind: 'missing' }
    /** sample はエディタの見本（まだ件が無い） */
    | { kind: 'item'; feed: FeedName; item: FeedItem; sample: boolean };

/**
 * 部品の `source`・`item` から、見せる 1 件を決める（純粋）。エディタ（editing）では、件が無ければ見本を出す
 * （部屋で人が集まったときの見た目を、置くときに決められるように）。
 */
export function feedBindingOf(
    binding: { source: string; item: number },
    config: FeedData | null,
    items: readonly FeedItem[] | null,
    options: { here: string | null; editing: boolean },
): FeedBinding {
    if (!binding.source) return { kind: 'none' };
    if (!config) return { kind: 'missing' };
    const picked = items
        ? pickFeedItem(items, { here: options.here, excludeHere: config.excludeHere, item: binding.item })
        : null;
    if (picked) return { kind: 'item', feed: config.feed, item: picked, sample: false };
    return options.editing
        ? { kind: 'item', feed: config.feed, item: FEED_SAMPLES[config.feed], sample: true }
        : { kind: 'missing' };
}

export function useFeedBinding(binding: { source: string; item: number }): FeedBinding {
    const { entities } = useWorld();
    const editing = useEditorPreview();
    const here = useCurrentInstanceId();
    const config = binding.source ? feedSourceOf(entities.values(), binding.source) : null;
    const items = useFeed(config?.feed ?? null, config?.limit ?? 1);
    return feedBindingOf(binding, config, items, { here, editing });
}
