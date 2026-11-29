/**
 * フィード（本体が配る、ワールドから読める情報）を読む口。SNS の画面とエディタが渡す（world.html では渡さないので読めない）。
 * 本体の部品（ポータル）と mod の `Ubi.feed` が同じ口を使う。設計は docs/design/feeds.md。
 */
import type { FeedItem, FeedName } from '@ubichill/shared';
import { createContext, useContext, useEffect, useState } from 'react';

/** フィードを読む（新しい順・人数の多い順など、並びはフィードが決める）。読めなければ投げる */
export type FeedReader = <N extends FeedName>(name: N, limit: number) => Promise<FeedItem<N>[]>;

const FeedReaderContext = createContext<FeedReader | null>(null);

export const FeedReaderProvider = FeedReaderContext.Provider;

export const useFeedReader = (): FeedReader | null => useContext(FeedReaderContext);

/** 今いるインスタンスの ID（フィードを行き先にするとき、ここを除く）。部屋の画面が渡す。エディタでは null */
const CurrentInstanceContext = createContext<string | null>(null);

export const CurrentInstanceProvider = CurrentInstanceContext.Provider;

export const useCurrentInstanceId = (): string | null => useContext(CurrentInstanceContext);

/** 読み直す間隔。にぎわいは数十秒で変わる */
export const FEED_REFRESH_MS = 30_000;

/**
 * フィードを読み続ける（画面が見えている間、{@link FEED_REFRESH_MS} ごと）。読む口が無い・name が null のときは null。
 * 読めなかったときは前の結果を残す（一度も読めていなければ null）。
 */
export function useFeed<N extends FeedName>(name: N | null, limit: number): FeedItem<N>[] | null {
    const reader = useFeedReader();
    const [result, setResult] = useState<{ key: string; items: FeedItem<N>[] } | null>(null);
    const key = name ? `${name}:${limit}` : '';
    useEffect(() => {
        if (!reader || !name) return;
        const state = { cancelled: false };
        const load = () => {
            if (document.hidden) return;
            reader(name, limit).then(
                (items) => {
                    if (!state.cancelled) setResult({ key: `${name}:${limit}`, items });
                },
                () => undefined,
            );
        };
        load();
        const timer = window.setInterval(load, FEED_REFRESH_MS);
        document.addEventListener('visibilitychange', load);
        return () => {
            state.cancelled = true;
            window.clearInterval(timer);
            document.removeEventListener('visibilitychange', load);
        };
    }, [reader, name, limit]);
    return reader && name && result?.key === key ? result.items : null;
}
