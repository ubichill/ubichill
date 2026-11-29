/**
 * FEED_READ の中身を確かめる（Worker は信頼しない）。mod が読めるのは公開のフィードだけで、件数は 1〜フィードの上限に収める。
 * どのフィードが公開か・上限はいくつかは shared の FEEDS が決め、ここはそれを Worker の頼みに当てるだけ（docs/design/feeds.md）。
 */
import { type FeedName, feedLimit, isFeedName, modCanReadFeed, UbiErrorCode } from '@ubichill/shared';

export type FeedReadRequest =
    | { ok: true; name: FeedName; limit: number }
    | { ok: false; code: UbiErrorCode; message: string };

/** フィードの規則。テストで公開でないフィードを試すために差し替えられるようにする */
export interface FeedRules {
    isFeedName: (value: string) => value is FeedName;
    modCanReadFeed: (name: FeedName) => boolean;
    feedLimit: (name: FeedName, limit: number | undefined) => number;
}

const SHARED_RULES: FeedRules = { isFeedName, modCanReadFeed, feedLimit };

/** 断るときの文に載せる mod の値（長い名前で診断を埋めさせない） */
const shown = (value: unknown): string =>
    typeof value === 'string' ? JSON.stringify(value.slice(0, 64)) : typeof value;

export function checkFeedRead(
    payload: { name?: unknown; limit?: unknown },
    rules: FeedRules = SHARED_RULES,
): FeedReadRequest {
    const { name, limit } = payload;
    if (typeof name !== 'string' || !rules.isFeedName(name)) {
        return { ok: false, code: UbiErrorCode.FEED_NOT_ALLOWED, message: `知らないフィードです: ${shown(name)}` };
    }
    if (!rules.modCanReadFeed(name)) {
        return { ok: false, code: UbiErrorCode.FEED_NOT_ALLOWED, message: `mod は個人のフィードを読めません: ${name}` };
    }
    return { ok: true, name, limit: rules.feedLimit(name, typeof limit === 'number' ? limit : undefined) };
}
