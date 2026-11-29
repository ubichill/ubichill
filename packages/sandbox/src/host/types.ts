/**
 * Host (main thread) 側の型定義。
 *
 * - HostHandlers          : Worker からのコマンドを受ける Host 側コールバック群
 * - ModWorkerInfo      : ModRegistry が保持する 1 Worker のメタ情報
 * - ModHostManagerOptions : ModHostManager の生成オプション
 */
import type {
    CanvasCursorData,
    CanvasStrokeData,
    CmdGrip,
    CmdRide,
    ComponentInstance,
    EmitRoute,
    EntityPatchPayload,
    FeedItem,
    FeedName,
    FetchOptions,
    FetchResult,
    InputFrameEvent,
    MediaLoadOptions,
    ModGuestCommand,
    ModHostEvent,
    ModWorkerMessage,
    ResolvedRef,
    RpcIdentityTokenResult,
    RpcSurfaceOpenResult,
    SurfaceState,
    VNode,
} from '@ubichill/shared';
import type { HostFetchContext } from './fetchHandler';
import type { TickMetric } from './modDiagnostics';

export type { EmitRoute, EmitScope, FetchOptions, FetchResult, ResolvedRef } from '@ubichill/shared';

/** 描く面を開いた Host に、Manager が渡すもの。面は Worker と同じだけ生きる（頼み直されたら置き直す）。 */
export interface HostSurfaceContext {
    /** Worker を止めた（destroy）とき・面を置き直すときに abort する。置いた `<canvas>` と監視を片付けるのに使う。 */
    readonly signal: AbortSignal;
    /** 面の状態（大きさ・止める合図・画面上の位置）が変わったら Worker に送る。 */
    sendState(state: SurfaceState): void;
}

/** 描く面を開いた結果。`canvas` は Worker へ移す（送った後は Host から触らない）。 */
export type HostSurfaceOpened = RpcSurfaceOpenResult<OffscreenCanvas>;

export type HostHandlers<TPayloadMap extends Record<string, unknown> = Record<string, unknown>> = {
    onGetEntity?: (id: string) => ComponentInstance | undefined;
    onQueryEntities?: (entityType: string) => ComponentInstance[];
    onCreateEntity?: (entity: Omit<ComponentInstance, 'id'>) => Promise<ComponentInstance>;
    onUpdateEntity?: (id: string, patch: EntityPatchPayload) => Promise<void>;
    onDestroyEntity?: (id: string) => Promise<void>;
    /** context.signal は mod の取り消し・制限時間・Worker 破棄で abort される。通信はこれで止めること。 */
    onFetch?: (
        url: string,
        options?: FetchOptions,
        context?: HostFetchContext,
    ) => Promise<FetchResult<string | ArrayBuffer>>;
    onMessage?: (msg: ModWorkerMessage<TPayloadMap>) => void;
    /** Worker が Ubi.identity.token() を呼んだときに発火する。失敗は UbiError を投げる。 */
    onIdentityToken?: (audience: string, context: { signal: AbortSignal }) => Promise<RpcIdentityTokenResult>;
    /**
     * Worker が Ubi.feed.read() を呼んだときに発火する。name・limit は確かめた値（mod が読める公開のフィード・1〜上限）。
     * 読めないときは UbiError（`FEED_UNAVAILABLE`・`FEED_READ_FAILED`）を投げる。context.signal は取り消し・制限時間・Worker 破棄で abort される。
     */
    onFeedRead?: (name: FeedName, limit: number, context: { signal: AbortSignal }) => Promise<readonly FeedItem[]>;
    /**
     * Worker が Ubi.portal.open() を呼んだときに発火する。本体の確かめる画面を出し、移らずに流れが終わったら解決する。
     * instanceId はこのサーバーのインスタンスの ID の形を確かめたもの、label は画面に出せる形に整えたもの（無ければ null）。
     * 続けて頼まれたら UbiError（`PORTAL_BUSY`）、移れない画面なら `PORTAL_UNAVAILABLE` を投げる。
     */
    onPortalTravel?: (instanceId: string, options: { label: string | null }) => Promise<void>;
    onReady?: () => void;
    /** Worker の初期化が失敗したとき (構文エラー等) に発火。Host はローディングを終了する */
    onInitFailed?: (error: string) => void;
    onNetworkBroadcast?: (type: string, data: unknown) => void;
    onEventEmit?: (
        type: string,
        data: unknown,
        route: EmitRoute,
        targetType: string | undefined,
        senderComponentInstanceId: string | undefined,
    ) => void;
    onCommand?: (command: ModGuestCommand) => void;
    /** Worker 起動時に Ubi.state から導出した Inspector 用スキーマを報告する */
    onEditorSchema?: (componentType: string, schema: Record<string, unknown>) => void;
    /**
     * Worker が Ubi.ui.render() を呼ぶたびに発火する。
     * vnode が null の場合はアンマウント（Ubi.ui.unmount()）。
     * VNodeRenderer で実 DOM に変換して描画する。
     */
    onRender?: (targetId: string, vnode: VNode | null) => void;
    /** Worker が Ubi.canvas.frame() を呼んだときに発火する（毎フレーム） */
    onCanvasFrame?: (targetId: string, activeStroke: CanvasStrokeData | null, cursors: CanvasCursorData[]) => void;
    /** Worker が Ubi.grip の hold/release/setHover を呼んだときに発火する */
    onGripCommand?: (payload: CmdGrip['payload'], senderComponentInstanceId: string | undefined) => void;
    /** Worker が Ubi.ride の mount/dismount を呼んだときに発火する */
    onRideCommand?: (payload: CmdRide['payload'], senderComponentInstanceId: string | undefined) => void;
    /** Worker が Ubi.canvas.commitStroke() を呼んだときに発火する */
    onCanvasCommitStroke?: (targetId: string, stroke: CanvasStrokeData) => void;
    /** Worker が Ubi.canvas.replaceStrokes() を呼んだときに発火する */
    onCanvasReplaceStrokes?: (targetId: string, strokes: CanvasStrokeData[]) => void;
    /**
     * Worker が Ubi.surface.open() を呼んだときに発火する。Component の箱に `<canvas>` を置いて OffscreenCanvas を返す。
     * 使えない環境では `UNSUPPORTED_FEATURE`、今は置けないだけ（置く場所がまだ無い等）なら SDK が頼み直せる
     * `RPC_HANDLER_ERROR` の UbiError を投げる。頼み直されたときは、前の面の `signal` を abort してから呼ぶ。
     */
    onSurfaceOpen?: (context: HostSurfaceContext) => HostSurfaceOpened;
    /** Worker が Ubi.media.load() を呼んだときに発火する */
    onMediaLoad?: (
        targetId: string,
        url: string,
        mediaType?: 'hls' | 'video' | 'auto',
        kind?: 'audio' | 'video',
        options?: MediaLoadOptions & { loadId: string },
    ) => void | Promise<void>;
    /** Worker が Ubi.media.play() を呼んだときに発火する */
    onMediaPlay?: (targetId: string) => void;
    /** Worker が Ubi.media.pause() を呼んだときに発火する */
    onMediaPause?: (targetId: string) => void;
    /** Worker が Ubi.media.seek() を呼んだときに発火する */
    onMediaSeek?: (targetId: string, time: number) => void;
    /** Worker が Ubi.media.setVolume() を呼んだときに発火する */
    onMediaSetVolume?: (targetId: string, volume: number) => void;
    /** Worker が Ubi.media.destroy() を呼んだときに発火する */
    onMediaDestroy?: (targetId: string) => void;
    /** Worker が Ubi.media.setVisible() を呼んだときに発火する */
    onMediaSetVisible?: (targetId: string, visible: boolean) => void;
    /** Worker が Ubi.media.setDeviceControl() を呼んだときに発火する */
    onMediaSetDeviceControl?: (targetId: string, enabled: boolean) => void;
    /**
     * Worker が Ubi.log() を呼んだときに発火する。
     * デフォルト実装は ModHostManager が console[level] で出力する。
     * オーバーライドして UI パネルに表示することも可能。
     */
    onLog?: (level: 'debug' | 'info' | 'warn' | 'error', message: string, modId?: string) => void;
    /**
     * Tick 送信直前に発火するパフォーマンスフック（setMetricHandler が登録済みの場合のみ）。
     * deltaMs: rAF の実フレーム間隔。commandProcessingMs: 前Tickのホスト側コマンド処理累積時間。
     */
    onTickComplete?: (metric: TickMetric) => void;
};

/**
 * ModRegistry に記録される 1 Worker のメタ情報。
 */
export interface ModWorkerInfo {
    readonly modId: string;
    readonly componentInstanceId: string | undefined;
    readonly entityId: string | undefined;
    readonly parentEntityId: string | undefined;
    readonly componentType: string | undefined;
    /** 参照フィールドの今の配線。emit の `ref` と `scope: 'referrers'` の解決に使う（作者が Editor で変えると変わる）。 */
    readonly refs: () => readonly ResolvedRef[];
    readonly startedAt: number;
    /** @internal クロス Worker emit のための直接送信ハンドル。 */
    readonly _sendEvent: (event: ModHostEvent) => void;
}

export interface ModHostManagerOptions<TPayloadMap extends Record<string, unknown> = Record<string, unknown>> {
    modCode: string;
    worldId?: string;
    myUserId?: string;
    modId?: string;
    /** 権限の許可の対象（作者＋mod の ID。`permissionSubject`）。拒否の診断に載せ、UI が「許可」に変えるときに使う。 */
    permissionSubject?: string;
    /** Worker (= 1 Component インスタンス) を識別する flat ID。`Ubi.componentInstanceId` として参照可能。 */
    componentInstanceId?: string;
    /** 自 Worker が乗っている Entity (GameObject) の id。`Ubi.entityId` として参照可能。 */
    entityId?: string;
    /** 自 Entity の親 Entity の id。emit ルーティング (parent / subtree) で使用。 */
    parentEntityId?: string;
    /** この Worker が担当する Component 型 (`modId:componentName`)。 */
    componentType?: string;
    /** 参照フィールドの今の配線を返す。emit の `ref` / `scope: 'referrers'` の解決に使う。 */
    refs?: () => readonly ResolvedRef[];
    /** modアセットのベースURL（Worker で Ubi.modBase として参照可能） */
    modBase?: string;
    /** 同梱アセットの相対パス → SRI。lock で固定した manifest の assetIntegrity。Ubi.asset はこれと照合する。 */
    assetIntegrity?: Readonly<Record<string, string>>;
    /** この Component が監視する他 Component 型一覧（mod.json の watchEntityTypes）。SDK の state 自動同期に使用 */
    watchEntityTypes?: string[];
    /** Worker 起動時点で watchEntityTypes にマッチしている既存エンティティ。SDK がmodコード実行前に state.local へ同期反映する */
    initialEntities?: ComponentInstance[];
    handlers: HostHandlers<TPayloadMap>;
    /**
     * 静的モード（authorizeCapability 未指定）のときに許可する capability 一覧。
     * on-demand モードでは authorizeCapability 側が判定するためこの一覧は使われない。
     * 未指定でも default-deny（コアコマンドのみ許可）で全許可はしない。
     */
    capabilities?: string[];
    /**
     * 認可コールバック。渡すと capability ゲートは静的 allowlist ではなくこの関数を判断源にする。
     * **同期で即時判定**する（承認は読み込み時に確定済み・実行時は保留しない）。
     * 未指定なら従来通り `capabilities` からの静的 allowlist で判定する。
     */
    authorizeCapability?: (capability: string) => boolean;
    maxExecutionTime?: number;
    onResourceLimitExceeded?: (reason: string) => void;
    tickFps?: number;
    disableAutoTick?: boolean;
    /** DOM 入力（マウス・キーボード）の自動収集を無効化する（デフォルト: false = 有効） */
    disableAutoInput?: boolean;
    /**
     * Worker へ渡す直前の入力イベントを絞り込む。入力フォーカスなどHost側のポリシー用。
     * InputCollector は共有したままなので、他Workerの入力配送には影響しない。
     */
    filterInputEvents?: (events: InputFrameEvent[]) => InputFrameEvent[];
}
