/**
 * Worker の FEED_READ を処理する（React 非依存の本体。useModHostServices が束ねる）。
 * 名前（mod が読める公開のフィードか）と件数は sandbox が確かめてから届く。ここは読む口につなぎ、失敗を mod に分かる形にする。
 */
import { type FeedItem, type FeedName, UbiError, UbiErrorCode } from '@ubichill/shared';

/** フィードを読む（並びはフィードが決める）。読めなければ投げる */
export type ReadFeed = <N extends FeedName>(name: N, limit: number) => Promise<FeedItem<N>[]>;

export type ModFeedHandler = (name: FeedName, limit: number) => Promise<FeedItem[]>;

export function createModFeed(readFeed: ReadFeed | null): ModFeedHandler {
    return async (name, limit) => {
        if (!readFeed) throw new UbiError(UbiErrorCode.FEED_UNAVAILABLE, 'この画面ではフィードを読めません');
        // 読む口の失敗の中身（通信先の URL など）は mod に渡さず、読めなかったことだけを伝える
        const items = await readFeed(name, limit).catch(() => {
            throw new UbiError(UbiErrorCode.FEED_READ_FAILED, `フィード ${name} を読めませんでした`);
        });
        // 読む口は結果を使い回すので、写しを渡す。読む口が多く返しても limit で切る
        return items.slice(0, limit);
    };
}
