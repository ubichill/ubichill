import { describe, expectTypeOf, it } from 'vitest';
import type { FeedItem, FeedName } from '../feed/feeds';
import type { ModFeedItem, ModFeedName } from './types';

describe('mod から見たフィードの型', () => {
    // 型の食い違いは tsc（typecheck・shared の build）が落とす
    it('feed/feeds.ts の FeedName・FeedItem と同じ（フィードを足したら FEED_NAMES と FeedItems の両方に足す）', () => {
        expectTypeOf<ModFeedName>().toEqualTypeOf<FeedName>();
        expectTypeOf<ModFeedItem>().toEqualTypeOf<FeedItem>();
        expectTypeOf<ModFeedItem<'instances.lively'>>().toEqualTypeOf<FeedItem<'instances.lively'>>();
    });
});
