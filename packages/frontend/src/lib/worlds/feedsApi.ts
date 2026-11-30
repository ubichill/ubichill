/** フィードを本体の API から読む（`GET /api/v1/feeds/<名前>`）。同じフィードを並べて読んでも、少しの間は 1 回にまとめる */
import type { FeedItem, FeedName } from '@ubichill/shared';
import type { FeedReader } from '@/world/feedContext';
import { API_BASE } from '../api';
import { createCachedFeedReader } from './feedCache';

export async function fetchFeed<N extends FeedName>(name: N, limit: number): Promise<FeedItem<N>[]> {
    const res = await fetch(`${API_BASE}/api/v1/feeds/${encodeURIComponent(name)}?limit=${limit}`, {
        credentials: 'include',
    });
    if (!res.ok) throw new Error(`フィード ${name} を読めませんでした（${res.status}）`);
    const body = (await res.json()) as { items?: unknown };
    if (!Array.isArray(body.items)) throw new Error(`フィード ${name} の形が違います`);
    return body.items as FeedItem<N>[];
}

/** SNS の画面とエディタが渡す読む口 */
export const apiFeedReader: FeedReader = createCachedFeedReader(fetchFeed);
