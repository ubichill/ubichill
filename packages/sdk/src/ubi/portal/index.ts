import { CommandType, PORTAL_TRAVEL_TIMEOUT_MS } from '@ubichill/shared/mod/protocol';
import type { RpcFn } from '../types';

/** Host が待つのをやめた知らせが先に届くよう、SDK 側はこれだけ長く待つ。 */
const PORTAL_RPC_GRACE_MS = 5_000;

export type PortalOpenOptions = {
    /**
     * 本体の確かめる画面に出す行き先の名前（60 文字まで。改行・制御文字は除く）。
     * 本体が行き先のワールドの名前を引けたときはそちらを出すので、名前を偽って誘うことはできない。
     */
    label?: string;
};

export type PortalModule = {
    /**
     * 見る人に、このサーバーのほかのインスタンスへ移るかを尋ねる。本体が確かめる画面を出し、移るのは見る人が選んだときだけ
     * （mod が勝手に人を動かすことはできない）。権限 `portal:travel`（safe）。
     *
     * `instanceId` はこのサーバーのインスタンスの ID（`Ubi.feed.read('instances.lively')` の `id` など）。
     * ボタンを押したときなど、見る人の操作に応えて呼ぶ。
     *
     * - 移らずに流れが終わったら解決する（断った・行き先に入れなかった・ほかの移る流れの途中だった）。
     * - 移ったときは今のインスタンスを出て mod も止まるので、解決しない（後ろに続く処理は走らない）。
     *
     * 失敗は UbiError: この画面では移れない（world.html・エディタのプレビュー）は `PORTAL_UNAVAILABLE`、
     * ID の形が違う（ほかのサーバーの `ID@ドメイン` を含む）は `PORTAL_INVALID_INSTANCE`、前の頼みの画面が出ている・
     * 終わって間もない（3 秒）は `PORTAL_BUSY`。
     * 古い Host（プロトコル v8 以前）には `Ubi.portal` 自体が無いので、`Ubi.runtime?.supports('portal')` で確かめてから使う。
     */
    open(instanceId: string, options?: PortalOpenOptions): Promise<void>;
};

export function createPortalModule(rpc: RpcFn): PortalModule {
    return {
        open: (instanceId, options) =>
            rpc<void>(
                {
                    type: CommandType.PORTAL_TRAVEL,
                    payload: options?.label === undefined ? { instanceId } : { instanceId, label: options.label },
                },
                { timeoutMs: PORTAL_TRAVEL_TIMEOUT_MS + PORTAL_RPC_GRACE_MS },
            ),
    };
}
