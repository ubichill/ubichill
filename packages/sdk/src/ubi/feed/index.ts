import { CommandType, FEED_READ_TIMEOUT_MS } from '@ubichill/shared/mod/protocol';
import type { ModFeedItem as FeedItem, ModFeedName as FeedName } from '@ubichill/shared/mod/types';
import type { RpcFn } from '../types';

/** Host の制限時間が先に切れて FEED_READ_FAILED が届くよう、SDK 側はこれだけ長く待つ。 */
const FEED_RPC_GRACE_MS = 5_000;

export type FeedReadOptions = {
    /** 読む件数。書かなければ 5、上限はフィードごと（`instances.lively` は 20）。範囲の外は Host が 1〜上限に収める。 */
    limit?: number;
};

export type FeedModule = {
    /**
     * 本体が配るフィード（ワールドから読める情報）を読む。権限 `feed:read`（safe）。
     *
     * - `'instances.lively'`: このサーバーの、だれでもそのまま入れるインスタンスのうち 2 人以上いるものを人数の多い順に。
     *   各項目の `id` は `Ubi.portal.open` に渡せる。
     * - mod が読めるのは公開のフィード（だれに見せてもよい情報）だけ。結果を `Ubi.state` で共有してもよい。
     *   ただしインスタンスの `id` は見る人のサーバーのもの。ほかのサーバーから来た人がいる部屋で共有した `id` は、
     *   その人の `Ubi.portal.open` では見つからない（それぞれが自分で読んだ `id` を使う）。
     * - 本体が少しの間使い回すので、数十秒ごとに読み直す程度でよい（同じ結果が返ることがある）。
     *
     * 失敗は UbiError: この画面では読めない（world.html など）は `FEED_UNAVAILABLE`、知らない名前・個人のフィードは
     * `FEED_NOT_ALLOWED`、通信の失敗・時間切れは `FEED_READ_FAILED`（少し待てば読めることがある）。
     * 古い Host（プロトコル v8 以前）には `Ubi.feed` 自体が無いので、`Ubi.runtime?.supports('feed')` で確かめてから使う。
     */
    read<N extends FeedName>(name: N, options?: FeedReadOptions): Promise<FeedItem<N>[]>;
};

export function createFeedModule(rpc: RpcFn): FeedModule {
    return {
        read<N extends FeedName>(name: N, options?: FeedReadOptions) {
            return rpc<FeedItem<N>[]>(
                {
                    type: CommandType.FEED_READ,
                    payload: options?.limit === undefined ? { name } : { name, limit: options.limit },
                },
                { timeoutMs: FEED_READ_TIMEOUT_MS + FEED_RPC_GRACE_MS },
            );
        },
    };
}
