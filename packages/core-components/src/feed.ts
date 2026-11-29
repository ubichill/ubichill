/**
 * フィード（本体が配る、ワールドから読める情報）の名前。本体の部品の data が名前で指すので、ここに置く。
 * 中身の形と、だれに見せてよい情報か（公開・個人）は shared の `FEEDS` が決める。
 */
export const FEED_NAMES = ['instances.lively'] as const;
export type FeedName = (typeof FEED_NAMES)[number];

export const isFeedName = (value: string): value is FeedName => (FEED_NAMES as readonly string[]).includes(value);
