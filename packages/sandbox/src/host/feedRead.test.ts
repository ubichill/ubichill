import { FEEDS, type FeedName, feedLimit, isFeedName } from '@ubichill/shared';
import { describe, expect, it } from 'vitest';
import { checkFeedRead } from './feedRead';

describe('checkFeedRead', () => {
    it('公開のフィードは、件数を 1〜上限に収めて通す（書いていない・数でない件数は既定）', () => {
        const max = FEEDS['instances.lively'].maxLimit;
        expect(checkFeedRead({ name: 'instances.lively', limit: 3 })).toEqual({
            ok: true,
            name: 'instances.lively',
            limit: 3,
        });
        expect(checkFeedRead({ name: 'instances.lively', limit: 1e9 })).toMatchObject({ limit: max });
        expect(checkFeedRead({ name: 'instances.lively', limit: -1 })).toMatchObject({ limit: 1 });
        const fallback = feedLimit('instances.lively', undefined);
        expect(checkFeedRead({ name: 'instances.lively' })).toMatchObject({ limit: fallback });
        expect(checkFeedRead({ name: 'instances.lively', limit: '20' })).toMatchObject({ limit: fallback });
        expect(checkFeedRead({ name: 'instances.lively', limit: Number.POSITIVE_INFINITY })).toMatchObject({
            limit: fallback,
        });
    });

    it('知らない名前・文字列でない名前は断り、長い名前は短く切って文に載せる', () => {
        const long = checkFeedRead({ name: 'x'.repeat(10_000) });
        expect(long).toMatchObject({ ok: false, code: 'FEED_NOT_ALLOWED' });
        expect(long.ok ? '' : long.message.length).toBeLessThan(120);
        expect(checkFeedRead({ name: { toString: () => 'instances.lively' } })).toMatchObject({ ok: false });
        expect(checkFeedRead({ name: 'INSTANCES.LIVELY' })).toMatchObject({ ok: false });
        expect(checkFeedRead({})).toMatchObject({ ok: false, code: 'FEED_NOT_ALLOWED' });
    });

    it('個人のフィードは mod には読ませない（名前を知っていても）', () => {
        const personal = 'instances.lively' as FeedName;
        const result = checkFeedRead(
            { name: personal, limit: 5 },
            { isFeedName, feedLimit, modCanReadFeed: (name) => name !== personal },
        );
        expect(result).toMatchObject({ ok: false, code: 'FEED_NOT_ALLOWED' });
        expect(result.ok ? '' : result.message).toContain('個人のフィード');
    });
});
