/**
 * commandDispatch — Worker からの ModGuestCommand を HostHandlers へ振り分ける。
 *
 * ModHostManager から分離した「コマンドルーティング」の関心事。新しいコマンドを足すときは
 * ここに 1 case 足すだけでよい（Manager 本体は触らない）。判別可能ユニオンの switch なので
 * payload は型安全に narrowing される。
 *
 * RPC（id を持つコマンド）の戻り値は dispatchCommand の返り値になり、Manager が
 * EVT_RPC_RESPONSE に載せる。fire-and-forget は undefined を返す。
 */
import {
    CommandType,
    FEED_READ_TIMEOUT_MS,
    FETCH_LIMITS,
    type ModGuestCommand,
    type ModWorkerMessage,
    normalizeFetchLimits,
    PORTAL_TRAVEL_TIMEOUT_MS,
    UbiError,
    UbiErrorCode,
} from '@ubichill/shared';
import { checkFeedRead } from './feedRead';
import { abortedFetchResult } from './fetchHandler';
import { checkPortalTravel } from './portalTravel';
import type { HostHandlers, HostSurfaceContext } from './types';

/** RPC タイムアウトを型で判別するための専用エラー（文字列マッチをやめるため）。 */
export class RpcTimeoutError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'RpcTimeoutError';
    }
}

/**
 * RPC にタイムアウトを付ける。終わったら timer を外す（秒に数千回 RPC を送る mod で、timer と
 * 期限切れのエラーの生成を溜めない）。
 */
export function withRpcTimeout<T>(promise: Promise<T>, timeoutMs: number, cmdType: string): Promise<T> {
    const timeout = Promise.withResolvers<never>();
    const timer = setTimeout(
        () => timeout.reject(new RpcTimeoutError(`RPC タイムアウト (${timeoutMs}ms): ${cmdType}`)),
        timeoutMs,
    );
    return Promise.race([promise, timeout.promise]).finally(() => clearTimeout(timer));
}

/**
 * 1 tick に受け付ける Worker → Host のコマンドの数。正規の mod は 1 tick に数件〜数十件
 * （起動時にまとめて Entity を作っても数百件）。超えた分は捨てる。
 */
export const MAX_COMMANDS_PER_TICK = 512;

export interface CommandBudget {
    /** 1 件を数える。超えた最初の 1 件だけ `drop-first`（診断を 1 回にするため）。 */
    take(): 'accept' | 'drop-first' | 'drop';
    reset(): void;
}

export function createCommandBudget(limit: number): CommandBudget {
    const state = { used: 0 };
    return {
        take() {
            state.used += 1;
            if (state.used <= limit) return 'accept';
            return state.used === limit + 1 ? 'drop-first' : 'drop';
        },
        reset() {
            state.used = 0;
        },
    };
}

/**
 * EVENT_EMIT の data のおおよその大きさの上限（文字数・バイト数）。Host は data を配送先の Worker の数だけ
 * 複製するので、大きな data を毎フレーム送らせない。ワールド内のイベントは座標・ID などの小さな値を想定する。
 */
export const MAX_EMIT_DATA_BYTES = 64 * 1024;

function* childrenOf(item: object): Generator<unknown> {
    if (item instanceof Map) {
        for (const [key, value] of item) yield* [key, value];
    } else if (item instanceof Set || Array.isArray(item)) {
        yield* item;
    } else {
        for (const key of Object.keys(item)) yield* [key, (item as Record<string, unknown>)[key]];
    }
}

/** 値のおおよその大きさが max を超えるか。超えた時点で数えるのをやめる（巨大な値でも max の分しか辿らない）。 */
export function exceedsApproxSize(value: unknown, max: number): boolean {
    const pending: unknown[] = [value];
    const seen = new Set<object>();
    const size = { total: 0 };
    const add = (bytes: number): boolean => {
        size.total += bytes;
        return size.total > max;
    };
    while (pending.length > 0) {
        const item = pending.pop();
        if (typeof item === 'string') {
            if (add(item.length)) return true;
        } else if (typeof item !== 'object' || item === null) {
            if (add(8)) return true;
        } else if (!seen.has(item)) {
            seen.add(item);
            if (item instanceof ArrayBuffer || ArrayBuffer.isView(item)) {
                if (add(item.byteLength)) return true;
            } else {
                for (const child of childrenOf(item)) {
                    pending.push(child);
                    if (add(1)) return true;
                }
            }
        }
    }
    return false;
}

/** dispatchCommand が必要とする Manager 側のコンテキスト。 */
export interface CommandContext<TPayloadMap extends Record<string, unknown> = Record<string, unknown>> {
    handlers: HostHandlers<TPayloadMap>;
    /** RPC ハンドラにタイムアウトを付ける（Manager の静的値を使う）。 */
    withTimeout<T>(promise: Promise<T>, cmdType: string): Promise<T>;
    /** EVENT_EMIT の senderComponentInstanceId を解決する。 */
    senderComponentInstanceId(): string | undefined;
    /** CMD_LOG のフォールバック console 出力用プレフィックス。 */
    logPrefix: string;
    /** 取り消せるリクエストとして登録し、取り消し・制限時間で abort される signal を返す。 */
    openRequest(id: string, timeoutMs: number): AbortSignal;
    closeRequest(id: string): void;
    abortRequest(id: string): void;
    /** mod に同梱したアセットを integrity 照合のうえ読む。 */
    loadAsset(path: string, signal: AbortSignal): Promise<ArrayBuffer>;
    /** 描く面を置く権利を取る（置いてある面は 1 つ。頼み直されたら前の面を片付ける）。開けなかったら release で返す。 */
    claimSurface(): { context: HostSurfaceContext; release(): void };
}

/** promise と signal の abort のうち先に来た方で決着させる（ハンドラが signal を見なくても待ち続けない）。 */
async function raceWithAbort<T>(promise: Promise<T>, signal: AbortSignal, onAbort: () => T): Promise<T> {
    if (signal.aborted) return onAbort();
    const aborted = Promise.withResolvers<T>();
    const listener = () => {
        try {
            aborted.resolve(onAbort());
        } catch (error) {
            aborted.reject(error);
        }
    };
    signal.addEventListener('abort', listener, { once: true });
    try {
        return await Promise.race([promise, aborted.promise]);
    } finally {
        signal.removeEventListener('abort', listener);
    }
}

function abortError(signal: AbortSignal): UbiError {
    const timedOut = (signal.reason as { name?: string } | undefined)?.name === 'TimeoutError';
    return timedOut
        ? new UbiError(UbiErrorCode.FETCH_TIMEOUT, '制限時間内に読み込みが終わりませんでした')
        : new UbiError(UbiErrorCode.FETCH_ABORTED, '読み込みは取り消されました');
}

/**
 * コマンドを対応する HostHandler に振り分けて実行する。
 * RPC の戻り値（SCENE_CREATE の id / NETWORK_FETCH の結果 / SCENE_GET・QUERY の値）を返す。
 */
export async function dispatchCommand<TPayloadMap extends Record<string, unknown>>(
    command: ModGuestCommand,
    ctx: CommandContext<TPayloadMap>,
): Promise<unknown> {
    const { handlers, withTimeout } = ctx;
    switch (command.type) {
        case CommandType.SCENE_GET_ENTITY:
            return handlers.onGetEntity?.(command.payload.id) ?? null;
        case CommandType.SCENE_QUERY_ENTITIES:
            return handlers.onQueryEntities?.(command.payload.entityType) ?? [];
        case CommandType.SCENE_CREATE_ENTITY:
            return (
                await withTimeout(
                    handlers.onCreateEntity?.(command.payload.entity) ?? Promise.resolve(undefined),
                    command.type,
                )
            )?.id;
        case CommandType.SCENE_UPDATE_ENTITY:
            await withTimeout(
                handlers.onUpdateEntity?.(command.payload.id, command.payload.patch) ?? Promise.resolve(),
                command.type,
            );
            return undefined;
        case CommandType.SCENE_DESTROY_ENTITY:
            await withTimeout(handlers.onDestroyEntity?.(command.payload.id) ?? Promise.resolve(), command.type);
            return undefined;
        case CommandType.NETWORK_FETCH: {
            const { options } = command.payload;
            const signal = ctx.openRequest(command.id, normalizeFetchLimits(options).timeoutMs);
            try {
                return await raceWithAbort(
                    handlers.onFetch?.(command.payload.url, options, { signal }) ?? Promise.resolve(undefined),
                    signal,
                    () => abortedFetchResult(signal, options?.responseType),
                );
            } finally {
                ctx.closeRequest(command.id);
            }
        }
        case CommandType.ASSET_LOAD: {
            const signal = ctx.openRequest(command.id, FETCH_LIMITS.defaultTimeoutMs);
            try {
                return await raceWithAbort(ctx.loadAsset(command.payload.path, signal), signal, () => {
                    throw abortError(signal);
                });
            } finally {
                ctx.closeRequest(command.id);
            }
        }
        case CommandType.IDENTITY_TOKEN: {
            // ドメイン承認の画面を待つことがあるので、fetch と同じ制限時間にする。
            const signal = ctx.openRequest(command.id, FETCH_LIMITS.defaultTimeoutMs);
            try {
                const issue =
                    handlers.onIdentityToken?.(command.payload.audience, { signal }) ??
                    Promise.reject(
                        new UbiError(UbiErrorCode.IDENTITY_UNAVAILABLE, 'この Host は身元証明に対応していません'),
                    );
                return await raceWithAbort(issue, signal, () => {
                    throw abortError(signal);
                });
            } finally {
                ctx.closeRequest(command.id);
            }
        }
        case CommandType.FEED_READ: {
            const request = checkFeedRead(command.payload);
            if (!request.ok) throw new UbiError(request.code, request.message);
            if (!handlers.onFeedRead) {
                throw new UbiError(UbiErrorCode.FEED_UNAVAILABLE, 'この Host はフィードに対応していません');
            }
            const signal = ctx.openRequest(command.id, FEED_READ_TIMEOUT_MS);
            try {
                return await raceWithAbort(handlers.onFeedRead(request.name, request.limit, { signal }), signal, () => {
                    throw new UbiError(
                        UbiErrorCode.FEED_READ_FAILED,
                        `フィード ${request.name} を時間内に読めませんでした`,
                    );
                });
            } finally {
                ctx.closeRequest(command.id);
            }
        }
        case CommandType.PORTAL_TRAVEL: {
            const request = checkPortalTravel(command.payload);
            if (!request.ok) throw new UbiError(request.code, request.message);
            if (!handlers.onPortalTravel) {
                throw new UbiError(UbiErrorCode.PORTAL_UNAVAILABLE, 'この Host はほかのインスタンスへ移れません');
            }
            // 確かめる画面は閉じられないので、待つのをやめても画面と Host の流れはそのまま残る
            const signal = ctx.openRequest(command.id, PORTAL_TRAVEL_TIMEOUT_MS);
            try {
                await raceWithAbort(
                    handlers.onPortalTravel(request.instanceId, { label: request.label }),
                    signal,
                    () => {
                        throw new UbiError(UbiErrorCode.RPC_TIMEOUT, '確かめる画面の答えを待つのをやめました');
                    },
                );
                return undefined;
            } finally {
                ctx.closeRequest(command.id);
            }
        }
        case CommandType.CMD_ABORT:
            ctx.abortRequest(command.payload.requestId);
            return undefined;
        case CommandType.NETWORK_SEND_TO_HOST:
            handlers.onMessage?.({
                type: command.payload.type,
                payload: command.payload.data,
            } as ModWorkerMessage<TPayloadMap>);
            return undefined;
        case CommandType.NETWORK_BROADCAST:
            handlers.onNetworkBroadcast?.(command.payload.type, command.payload.data);
            return undefined;
        case CommandType.EVENT_EMIT: {
            // Worker は信頼しない: 配送先が読めない emit は捨てる（既定の範囲に広げない）
            const { payload } = command;
            const route =
                typeof payload.ref === 'string'
                    ? { ref: payload.ref }
                    : payload.scope
                      ? { scope: payload.scope }
                      : null;
            if (route) {
                handlers.onEventEmit?.(
                    payload.type,
                    payload.data,
                    route,
                    payload.targetType,
                    ctx.senderComponentInstanceId(),
                );
            }
            return undefined;
        }
        case CommandType.UI_RENDER:
            handlers.onRender?.(command.payload.targetId, command.payload.vnode);
            return undefined;
        case CommandType.EDITOR_SCHEMA:
            handlers.onEditorSchema?.(command.payload.componentType, command.payload.schema);
            return undefined;
        case CommandType.CANVAS_FRAME:
            handlers.onCanvasFrame?.(command.payload.targetId, command.payload.activeStroke, command.payload.cursors);
            return undefined;
        case CommandType.CANVAS_COMMIT_STROKE:
            handlers.onCanvasCommitStroke?.(command.payload.targetId, command.payload.stroke);
            return undefined;
        case CommandType.CANVAS_REPLACE_STROKES:
            handlers.onCanvasReplaceStrokes?.(command.payload.targetId, command.payload.strokes);
            return undefined;
        case CommandType.SURFACE_OPEN: {
            if (!handlers.onSurfaceOpen) {
                throw new UbiError(UbiErrorCode.UNSUPPORTED_FEATURE, 'この Host は描く面に対応していません');
            }
            const claim = ctx.claimSurface();
            try {
                return handlers.onSurfaceOpen(claim.context);
            } catch (error) {
                // 開けなかった（置く場所がまだ無い等）なら、次の open() で頼み直せるよう権利を返す
                claim.release();
                throw error;
            }
        }
        case CommandType.MEDIA_LOAD: {
            const options =
                command.payload.source && command.payload.loadId
                    ? {
                          source: command.payload.source,
                          targetId: command.payload.targetId,
                          presentation: command.payload.presentation ?? command.payload.kind,
                          sync: command.payload.sync,
                          deviceControl: command.payload.deviceControl,
                          loadId: command.payload.loadId,
                      }
                    : undefined;
            if (options) {
                await handlers.onMediaLoad?.(
                    command.payload.targetId,
                    command.payload.url,
                    command.payload.mediaType,
                    command.payload.kind,
                    options,
                );
            } else {
                await handlers.onMediaLoad?.(
                    command.payload.targetId,
                    command.payload.url,
                    command.payload.mediaType,
                    command.payload.kind,
                );
            }
            return undefined;
        }
        case CommandType.MEDIA_PLAY:
            handlers.onMediaPlay?.(command.payload.targetId);
            return undefined;
        case CommandType.MEDIA_PAUSE:
            handlers.onMediaPause?.(command.payload.targetId);
            return undefined;
        case CommandType.MEDIA_SEEK:
            handlers.onMediaSeek?.(command.payload.targetId, command.payload.time);
            return undefined;
        case CommandType.MEDIA_SET_VOLUME:
            handlers.onMediaSetVolume?.(command.payload.targetId, command.payload.volume);
            return undefined;
        case CommandType.MEDIA_DESTROY:
            handlers.onMediaDestroy?.(command.payload.targetId);
            return undefined;
        case CommandType.MEDIA_SET_VISIBLE:
            handlers.onMediaSetVisible?.(command.payload.targetId, command.payload.visible);
            return undefined;
        case CommandType.MEDIA_SET_DEVICE_CONTROL:
            handlers.onMediaSetDeviceControl?.(command.payload.targetId, command.payload.enabled);
            return undefined;
        case CommandType.CMD_GRIP:
            handlers.onGripCommand?.(command.payload, ctx.senderComponentInstanceId());
            return undefined;
        case CommandType.CMD_RIDE:
            handlers.onRideCommand?.(command.payload, ctx.senderComponentInstanceId());
            return undefined;
        case CommandType.CMD_LOG: {
            const { level, message } = command.payload;
            if (handlers.onLog) {
                handlers.onLog(level, message, ctx.logPrefix);
            } else {
                console[level](`${ctx.logPrefix} ${message}`);
            }
            return undefined;
        }
        default:
            handlers.onCommand?.(command);
            return undefined;
    }
}
