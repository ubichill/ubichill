/**
 * フィードの部品と、それを指す部品の問題（エディタで作者に知らせる）。部屋では断らず、件が無いものとして扱う。
 * 指した Entity にフィードの部品が無いことは、参照の検査（entityRef の component）が見る。
 */
import {
    CORE_COMPONENT_TYPES,
    effectiveFeedLimit,
    FEED_PART_MAX_ITEMS,
    type FeedData,
    FeedDataSchema,
    isFeedName,
    readCoreData,
} from '@ubichill/core-components';
import type { InitialEntity } from '../schemas/world.schema';

export interface FeedProblem {
    entityId: string;
    message: string;
}

/** フィードの部品を指せる部品 */
const BOUND_TYPES: ReadonlySet<string> = new Set([
    CORE_COMPONENT_TYPES.ui,
    CORE_COMPONENT_TYPES.text,
    CORE_COMPONENT_TYPES.image,
    CORE_COMPONENT_TYPES.portal,
]);

const flatten = (entities: readonly InitialEntity[]): InitialEntity[] =>
    entities.flatMap((entity) => [entity, ...flatten(entity.children)]);

export function findFeedProblems(entities: readonly InitialEntity[]): FeedProblem[] {
    const all = flatten(entities);
    const feeds = new Map<string, FeedData>(
        all.flatMap((entity) =>
            entity.components.flatMap((component) => {
                if (component.type !== CORE_COMPONENT_TYPES.feed) return [];
                const parsed = readCoreData(FeedDataSchema, component.data);
                return parsed.success ? [[entity.id, parsed.data] as const] : [];
            }),
        ),
    );
    const feedProblems = [...feeds].flatMap(([entityId, feed]): FeedProblem[] => [
        ...(isFeedName(feed.feed)
            ? []
            : [
                  {
                      entityId,
                      message: `フィード「${feed.feed}」はこの ubichill にありません（件が無いものとして扱います）`,
                  },
              ]),
        ...(feed.limit > FEED_PART_MAX_ITEMS
            ? [
                  {
                      entityId,
                      message: `読む件数は ${FEED_PART_MAX_ITEMS} 件までです（${feed.limit} 件は ${FEED_PART_MAX_ITEMS} 件にします）`,
                  },
              ]
            : []),
    ]);
    const bindingProblems = all.flatMap((entity) =>
        entity.components.flatMap((component): FeedProblem[] => {
            if (!BOUND_TYPES.has(component.type)) return [];
            const source = component.data.source;
            const item = component.data.item ?? 1;
            if (typeof source !== 'string' || source === '' || typeof item !== 'number') return [];
            const feed = feeds.get(source);
            if (!feed) return [];
            const limit = effectiveFeedLimit(feed.limit);
            return item > limit
                ? [
                      {
                          entityId: entity.id,
                          message: `${item} 件目は、フィード（${source}）の読む件数（${limit}）を超えるので出ません`,
                      },
                  ]
                : [];
        }),
    );
    return [...feedProblems, ...bindingProblems];
}
