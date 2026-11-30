import { z } from 'zod';
import { EntityIdRef } from './entityRef.js';

/**
 * フィード（本体が配る、ワールドから読める情報）の名前。本体の部品の data が名前で指すので、ここに置く。
 * 中身の形と、だれに見せてよい情報か（公開・個人）は shared の `FEEDS` が決める。
 */
export const FEED_NAMES = ['instances.lively'] as const;
export type FeedName = (typeof FEED_NAMES)[number];

export const isFeedName = (value: string): value is FeedName => (FEED_NAMES as readonly string[]).includes(value);

/** 1 つのフィードの部品が読む件数の上限（何件目を指せるかの上限も同じ）。大きい値は読む側が丸める */
export const FEED_PART_MAX_ITEMS = 20;

/** 読む件数（上限に丸める。新しい ubichill が上限を上げても、古い読む側は断らずに丸めて読む） */
export const effectiveFeedLimit = (limit: number): number => Math.min(limit, FEED_PART_MAX_ITEMS);

/**
 * `core:feed`（フィード）の data。読む側は知らないフィード名（新しい ubichill で足したもの）も断らず、件が無いものとして扱う。データの部品: 描かず、ほかの部品（UI・テキスト・イメージ・ポータル）が `source` で指して、
 * フィードの何件目かを見せる・行き先にする。見る人ごとに読む（個人のフィードも、見る人の画面にだけ出る）。未知キーは拒否する。
 */
export const FeedDataSchema = z
    .object({
        feed: z.string().max(100).default('instances.lively'),
        /** 読む件数（{@link FEED_PART_MAX_ITEMS} を超える値は丸める） */
        limit: z.number().int().min(1).default(5),
        /** 今いるインスタンスを除く（インスタンスのフィードだけで効く） */
        excludeHere: z.boolean().default(true),
    })
    .strict();
export type FeedData = z.infer<typeof FeedDataSchema>;

/**
 * フィードの部品を指す項目。UI・テキスト・イメージ・ポータルが持つ。`source` はフィードの部品を持つ Entity の ID
 * （空なら使わない）、`item` は何件目か（1 から）。
 */
export const FeedBindingShape = {
    source: EntityIdRef.default(''),
    item: z.number().int().min(1).default(1),
};

/**
 * 文の中の `{名前}` を、フィードの 1 件の値で置き換える。知らない名前・値の無い名前はそのまま残す（計算はしない）。
 */
export function fillFeedText(template: string, values: Readonly<Record<string, string | number>>): string {
    return template.replace(/\{([A-Za-z]+)\}/g, (whole, name: string) =>
        Object.hasOwn(values, name) ? String(values[name]) : whole,
    );
}
