import { describe, expect, it } from 'vitest';
import { FEED_PART_MAX_ITEMS, FeedDataSchema, fillFeedText } from './feed';
import { CORE_COMPONENT_TYPES, validateCoreComponentData } from './index';

describe('core:feed', () => {
    it('既定はにぎわっているインスタンスを 5 件、今いる所を除いて読む', () => {
        expect(FeedDataSchema.parse({})).toEqual({ feed: 'instances.lively', limit: 5, excludeHere: true });
    });

    it('知らないフィード・範囲の外の件数・知らない項目は断る', () => {
        expect(FeedDataSchema.safeParse({ feed: 'instances.secret' }).success).toBe(false);
        expect(FeedDataSchema.safeParse({ limit: 0 }).success).toBe(false);
        expect(FeedDataSchema.safeParse({ limit: FEED_PART_MAX_ITEMS + 1 }).success).toBe(false);
        expect(FeedDataSchema.safeParse({ limit: 2.5 }).success).toBe(false);
        expect(FeedDataSchema.safeParse({ query: 'x' }).success).toBe(false);
    });
});

describe('フィードの部品を指す項目（source・item）', () => {
    it('UI・テキスト・イメージ・ポータルが持ち、item は 1 から', () => {
        for (const type of [
            CORE_COMPONENT_TYPES.ui,
            CORE_COMPONENT_TYPES.text,
            CORE_COMPONENT_TYPES.image,
            CORE_COMPONENT_TYPES.portal,
        ]) {
            const ok = validateCoreComponentData(type, { source: 'lively', item: 3 });
            expect(ok.success, type).toBe(true);
            expect(validateCoreComponentData(type, { source: 'lively', item: 0 }).success, type).toBe(false);
            expect(validateCoreComponentData(type, { source: 'Lively Feed', item: 1 }).success, type).toBe(false);
        }
    });
});

describe('fillFeedText', () => {
    const values = { worldName: '夜のカフェ', people: 7 };

    it('{名前} を値で置き換える（数も文字にする）', () => {
        expect(fillFeedText('{worldName}・{people} 人', values)).toBe('夜のカフェ・7 人');
    });

    it('知らない名前・形の違う書き方はそのまま残す（計算しない）', () => {
        expect(fillFeedText('{unknown} {people+1} {{people}} { people }', values)).toBe(
            '{unknown} {people+1} {7} { people }',
        );
    });

    it('値の中の {名前} はもう一度置き換えない', () => {
        expect(fillFeedText('{worldName}', { worldName: '{people}', people: 1 })).toBe('{people}');
    });
});
