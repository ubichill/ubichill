/**
 * @ubichill/sdk — Mod developer public API
 *
 * mod開発者はここから import するだけで完結する。
 * 内部実装は @ubichill/ecs / @ubichill/sandbox に分離されている。
 *
 * Worker-safe（React・DOM 非依存）。
 * React / Host 側 API は Host パッケージ（@ubichill/react）に分離されている。
 */

import type { CORE_COMPONENT_TYPES as HOST_CORE_COMPONENT_TYPES } from '@ubichill/core-components/public';

/**
 * Host 組み込み Component の予約型名。データ形式そのものは Host が検証する。
 * Host の一覧（core-components）を書き写す。広げて作ると mod のバンドルが大きくなるため。ずれると型の検査が落ちる。
 */
export const CORE_COMPONENT_TYPES = {
    collider: 'core:collider',
    ui: 'core:ui',
    image: 'core:image',
    text: 'core:text',
    portal: 'core:portal',
    spawn: 'core:spawn',
    warp: 'core:warp',
    switch: 'core:switch',
    feed: 'core:feed',
    video: 'core:video',
    remix: 'core:remix',
    /**
     * 無くした部品で、Host は何も描かない（動画は `mediaTargets` で自分の枠に描く）。
     * 名前を消すと SDK の破壊的な変更になるので残す（`Ubi.runtime` の `media:surface` と同じ）。
     */
    media: 'core:media',
} as const satisfies typeof HOST_CORE_COMPONENT_TYPES & { media: 'core:media' };
// ECS + メッセージング型
export * from '@ubichill/ecs';
// Collider の型と幾何計算は「実行時の振る舞い」なので runtime が持つ。
// SDK が Component の実装パッケージに依存しないよう、ここから取る。
export {
    type ColliderData,
    type ColliderGeometry,
    type ColliderInstance,
    canContact,
    findOverlapping,
    isOverlapping,
    matchesCollisionLayers,
    type OverlapProbe,
    overlaps,
    resolveColliderGeometry,
} from '@ubichill/runtime';
// プロトコル型（@ubichill/shared より選択的に re-export）。
// barrel（'@ubichill/shared'）ではなく個別サブパスから import する: barrel は
// schemas/* の zod スキーマ群を抱えており、経由すると SDK の型定義バンドル生成
// （dts-bundle-generator）が実測で約80倍遅くなる（21秒 → 250ms、mod/entities.ts 参照）。
export type {
    AvailableComponent,
    ComponentInstance,
    CursorPosition,
    EntityComponent,
    EntityEphemeralPayload,
    EntityPatchPayload,
    User,
    UserStatus,
    WorldEntity,
    WorldEnvironmentData,
} from '@ubichill/shared/mod/entities';
// 統一エラー体系: modは UbiError / UbiErrorCode で失敗理由を判別できる
export { UbiError, UbiErrorCode } from '@ubichill/shared/mod/errors';
// このSDKが対応するワイヤープロトコルのバージョン（Host側 @ubichill/sandbox が実行時に
// ハンドシェイクする値と同じ定数）。SDKのnpm semverはこの値と自動連動しないため、
// mod開発者が「このSDKでビルドしたmodがどのHostバージョンと噛み合うか」を確認する
// 目安として公開する。実際の互換性チェックは Host 側の checkProtocolCompatibility が担う。
export { FETCH_LIMITS, PROTOCOL_VERSION } from '@ubichill/shared/mod/protocol';
export type {
    CanvasCursorData,
    CanvasStrokeData,
    CmdAbort,
    CmdAssetLoad,
    CmdCanvasCommitStroke,
    CmdCanvasFrame,
    CmdCanvasReplaceStrokes,
    CmdFeedRead,
    CmdIdentityToken,
    CmdLog,
    CmdNetworkBroadcast,
    CmdNetworkFetch,
    CmdNetworkSendToHost,
    CmdPortalTravel,
    CmdReady,
    CmdSceneCreateEntity,
    CmdSceneDestroyEntity,
    CmdSceneGetEntity,
    CmdSceneQueryEntities,
    CmdSceneSubscribeEntity,
    CmdSceneUnsubscribeEntity,
    CmdSceneUpdateEntity,
    CmdUiShowToast,
    CursorMovedCallback,
    CustomEventCallback,
    EntityUpdatedCallback,
    EvtCustom,
    EvtInput,
    EvtLifecycleInit,
    EvtLifecycleTick,
    EvtNetworkBroadcast,
    EvtPlayerCursorMoved,
    EvtPlayerJoined,
    EvtPlayerLeft,
    EvtRpcResponse,
    EvtSceneEntityUpdated,
    FeedItems,
    FetchError,
    FetchOptions,
    FetchResponseType,
    FetchResult,
    InputContextMenuData,
    InputFrameEvent,
    InputKeyDownData,
    InputKeyUpData,
    InputMouseDownData,
    InputMouseMoveData,
    InputMouseUpData,
    InputScrollData,
    LivelyInstance,
    MediaError,
    MediaLoadOptions,
    MediaMetadata,
    MediaPresentation,
    MediaSource,
    MediaSourceType,
    MediaState,
    MediaStatus,
    MediaSyncMode,
    MediaTimeline,
    MediaTimelineIntent,
    MediaTimelinePhase,
    MediaTimelineResult,
    MediaTimeRange,
    ModCommand,
    ModEvent,
    ModFeedItem as FeedItem,
    ModFeedName as FeedName,
    ModGuestCommand,
    ModHostEvent,
    ModWorkerMessage,
    RpcAssetLoadResult,
    RpcCreateEntityResult,
    RpcFeedReadResult,
    RpcGetEntityResult,
    RpcIdentityTokenResult,
    RpcNetworkFetchResult,
    RpcSurfaceOpenResult,
    SurfaceActivity,
    SurfaceRect,
    SurfaceState,
    TickCallback,
    UiPointerActionDetail,
    UserJoinedCallback,
    UserLeftCallback,
} from '@ubichill/shared/mod/types';
export type { Surfaces, Ubi, UbiFetchOptions } from './ubi';
// UbiSDK クラス（実装） + mod 向け公開型
export { UbiSDK } from './ubi';
export type { AssetLoadOptions } from './ubi/asset';
export type { ComponentConfig, DataField, DataFieldType } from './ubi/config';
export type { EmitOptions, EmitScope, EventRegistry, RefEmitOptions } from './ubi/event';
export type { FeedReadOptions } from './ubi/feed';
export type { Grip, GripOptions } from './ubi/grip';
export type { IdentityTokenOptions } from './ubi/identity';
export type { PortalOpenOptions } from './ubi/portal';
export type { Ride } from './ubi/ride';
export type { RuntimeFeature } from './ubi/runtime';
export type { Surface, SurfaceFrame, SurfacePointer } from './ubi/surface';
export type { EntityState, EntityStateFor, OmitId, UiRenderCostStat } from './ubi/types';
// 宣言的 grip ラッパーは別 export path: '@ubichill/sdk/gripable'
// (sandbox / 他の sub-package が JSX なしで型解決できるよう main entry から分離)
