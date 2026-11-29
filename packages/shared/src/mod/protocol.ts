/**
 * Ubichill modプロトコルの「コマンド名 / イベント名」カタログ。
 *
 * mod/types.ts の discriminated union のリテラル (`type: 'SCENE_GET_ENTITY'`) と
 * 1:1 で対応する。型は union が discriminant として守るが、値を書く箇所
 * (SDK の送信 / Host の switch / InputCollector の生成) はこの const を参照することで、
 * 文字列の散在を防ぎ・一覧性とリネーム容易性を得る。
 *
 * カテゴリ:
 *   CommandType    — Guest(Worker) → Host の RPC / Fire&Forget コマンド
 *   HostEventType  — Host → Guest(Worker) のイベント
 *   InputEventType — EVT_INPUT.payload.events[].type の入力サブイベント
 */

/**
 * modプロトコル（Guest(SDK) ↔ Host(Sandbox) のメッセージ契約）のバージョン。
 *
 * SDK は独立配布されるため「古い SDK で作られた mod」と「新しい Host」が
 * 通信する状況が必ず起きる。両者は初期化時に互いのバージョンを名乗り、
 * {@link checkProtocolCompatibility} で不一致を検出して開発者に警告する。
 *
 * ## 進化ルール（後方互換の生命線）
 * - `CommandType` / `HostEventType` / `InputEventType` の値は **削除・改名しない**（追加のみ）。
 *   値は文字列なので並べ替えは安全。ペイロードのフィールドは **optional でのみ** 追加する。
 * - 上記を守る「加算的変更」のたびに {@link PROTOCOL_VERSION} を +1 する。名前が増えなくても、ペイロードに
 *   古い Host が黙って捨てる意味（新しい配送先など）を足したときは上げ、`Ubi.runtime` の機能を足す。
 * - やむを得ず互換を壊す変更をしたときだけ {@link MIN_COMPATIBLE_PROTOCOL_VERSION} を上げる。
 *
 * 加算的進化である限り、あるバージョン V の実装は V 以下のすべてを理解できる。
 * したがって危険なのは「mod (guest) が Host より新しい」ケースだけ（Host が未対応の
 * コマンドを mod が使う恐れがある）。逆（古い mod × 新しい Host）は常に動く。
 */
// v3: MediaSource / MediaState / loadId と EVT_MEDIA_STATE を追加。
// v4: バイナリ fetch（responseType / maxBytes / timeoutMs）、ASSET_LOAD、CMD_ABORT を追加。
// v5: IDENTITY_TOKEN（外部サービス向けのサービストークン）を追加。
// v6: EVENT_EMIT の `ref`（参照フィールドで配送）と `scope: 'referrers'`、core:media を指す参照を Ubi.media の描画先にする。
//     名前は増えていないが、古い Host はこれらを黙って捨てるので版を上げる（mod は Ubi.runtime.supports で確かめる）。
// v7: CanvasStrokeData に任意の mode（'draw' | 'erase'）、CANVAS_REPLACE_STROKES（永続レイヤーの描き直し）を追加。
// v8: 描く面（SURFACE_OPEN で OffscreenCanvas を受け取り、EVT_SURFACE_STATE で大きさ・止める合図・位置を受ける）を追加。
// v9: フィードを読む FEED_READ（Ubi.feed）と、見る人にほかのインスタンスへ移るかを尋ねる PORTAL_TRAVEL（Ubi.portal）を追加。
export const PROTOCOL_VERSION = 9;

/**
 * これ未満のバージョンで作られた mod とは互換性がない下限。
 *
 * 現時点で破壊的変更はまだ無いため 0 = 「未バージョン管理時代（version 未名乗り）の
 * 旧 mod も含めて全部互換」。将来やむなく互換を壊す変更を入れたときに、
 * PROTOCOL_VERSION と一緒にこの値も引き上げる（そのとき旧 mod が incompatible になる）。
 */
export const MIN_COMPATIBLE_PROTOCOL_VERSION = 0;

/**
 * Worker バンドル (`format: 'iife', globalName: MOD_EXPORTS_GLOBAL_NAME`、
 * `packages/cli/src/build.ts`) が mod の `export` をまとめて公開するグローバル変数名。
 *
 * sandbox.worker.ts はmodコード実行後にこの変数の `.default` が関数であれば、
 * 「UIコンポーネントの既定エクスポート」として自動的に `Ubi.ui.render()` する
 * （mod開発者が初期レンダーを手動で1回呼ぶ手間を省く）。mod のソースが直接
 * 書くことのない名前を予約しているだけで、値そのものに意味は持たせない。
 */
export const MOD_EXPORTS_GLOBAL_NAME = '__ubichillModuleExports';

export type ProtocolCompatibilityLevel =
    /** 完全互換。 */
    | 'ok'
    /** 通信は成立するが、mod が使う新機能を Host が持たない恐れ（Host が古い）。 */
    | 'degraded'
    /** 破壊的変更をまたいでおり通信不能。mod の再ビルドが必要。 */
    | 'incompatible';

export interface ProtocolCompatibility {
    level: ProtocolCompatibilityLevel;
    hostVersion: number;
    guestVersion: number;
    /** degraded / incompatible のときの人間向け説明。 */
    message?: string;
}

/**
 * Host と Guest(mod/SDK) のプロトコルバージョン整合性を判定する純関数。
 * Host 側・Guest 側どちらからでも同じ関数で評価できる（自分の版と相手の版を渡す）。
 *
 * @param hostVersion   Host(Sandbox) のプロトコルバージョン
 * @param guestVersion  Guest(mod/SDK) のプロトコルバージョン（未名乗り＝旧世代は 0 を渡す）
 */
export function checkProtocolCompatibility(hostVersion: number, guestVersion: number): ProtocolCompatibility {
    if (guestVersion < MIN_COMPATIBLE_PROTOCOL_VERSION) {
        return {
            level: 'incompatible',
            hostVersion,
            guestVersion,
            message: `この mod はプロトコル v${guestVersion} 用ですが、Host は v${MIN_COMPATIBLE_PROTOCOL_VERSION} 以上を要求します（破壊的変更あり）。mod を最新 SDK で再ビルドしてください。`,
        };
    }
    if (hostVersion < guestVersion) {
        return {
            level: 'degraded',
            hostVersion,
            guestVersion,
            message: `この mod はプロトコル v${guestVersion} 用で、Host は v${hostVersion} です。mod が使う新しい機能は動作しない可能性があります。Host（本体）の更新を推奨します。`,
        };
    }
    return { level: 'ok', hostVersion, guestVersion };
}

/**
 * Host がバイト列を受け渡すときの上限。Host のメモリと待ち時間を守るための値で、mod は範囲内で上書きできる。
 * `timeoutMs` はドメイン承認の待ち時間を含む。
 */
export const FETCH_LIMITS = {
    defaultTimeoutMs: 120_000,
    maxTimeoutMs: 300_000,
    // 32 MiB / 256 MiB。`32 * 1024 * 1024` と書くと esbuild が副作用ありとみなし、
    // npm 版 SDK を使う mod のバンドルに使わなくても残る（#222）
    defaultMaxBytes: 33_554_432,
    maxBytes: 268_435_456,
} as const;

function clampLimit(value: number | undefined, fallback: number, max: number): number {
    if (value === undefined || !Number.isFinite(value) || value < 0) return fallback;
    return Math.min(value, max);
}

/** Host が Ubi.feed.read を待つ時間。過ぎたら FEED_READ_FAILED で返す（SDK はこれより少し長く待つ）。 */
export const FEED_READ_TIMEOUT_MS = 15_000;

/**
 * Ubi.portal.open で、見る人が確かめる画面に答えるのを待つ時間。過ぎたら Host は待つのをやめる
 * （画面は閉じない。SDK はこれより少し長く待つ）。
 */
export const PORTAL_TRAVEL_TIMEOUT_MS = 600_000;

/** mod が指定した timeoutMs / maxBytes を {@link FETCH_LIMITS} の範囲に収める（Host と SDK で同じ値を使う）。 */
export function normalizeFetchLimits(options?: { timeoutMs?: number; maxBytes?: number }): {
    timeoutMs: number;
    maxBytes: number;
} {
    return {
        timeoutMs: Math.max(
            1,
            clampLimit(options?.timeoutMs, FETCH_LIMITS.defaultTimeoutMs, FETCH_LIMITS.maxTimeoutMs),
        ),
        maxBytes: clampLimit(options?.maxBytes, FETCH_LIMITS.defaultMaxBytes, FETCH_LIMITS.maxBytes),
    };
}

/** Guest (Worker) → Host コマンド。 */
export const CommandType = {
    // scene (ECS)
    SCENE_GET_ENTITY: 'SCENE_GET_ENTITY',
    SCENE_QUERY_ENTITIES: 'SCENE_QUERY_ENTITIES',
    SCENE_CREATE_ENTITY: 'SCENE_CREATE_ENTITY',
    SCENE_UPDATE_ENTITY: 'SCENE_UPDATE_ENTITY',
    SCENE_DESTROY_ENTITY: 'SCENE_DESTROY_ENTITY',
    SCENE_SUBSCRIBE_ENTITY: 'SCENE_SUBSCRIBE_ENTITY',
    SCENE_UNSUBSCRIBE_ENTITY: 'SCENE_UNSUBSCRIBE_ENTITY',
    // network
    NETWORK_FETCH: 'NETWORK_FETCH',
    // asset
    ASSET_LOAD: 'ASSET_LOAD',
    // identity
    IDENTITY_TOKEN: 'IDENTITY_TOKEN',
    NETWORK_BROADCAST: 'NETWORK_BROADCAST',
    NETWORK_SEND_TO_HOST: 'NETWORK_SEND_TO_HOST',
    EVENT_EMIT: 'EVENT_EMIT',
    // ui
    UI_RENDER: 'UI_RENDER',
    UI_SHOW_TOAST: 'UI_SHOW_TOAST',
    // canvas
    CANVAS_FRAME: 'CANVAS_FRAME',
    CANVAS_COMMIT_STROKE: 'CANVAS_COMMIT_STROKE',
    CANVAS_REPLACE_STROKES: 'CANVAS_REPLACE_STROKES',
    // surface
    SURFACE_OPEN: 'SURFACE_OPEN',
    // feed（本体が配る公開の情報を読む）
    FEED_READ: 'FEED_READ',
    // portal（見る人にほかのインスタンスへ移るかを尋ねる。インスタンスの `portal:open`（ポータルを置く）とは別）
    PORTAL_TRAVEL: 'PORTAL_TRAVEL',
    // media
    MEDIA_LOAD: 'MEDIA_LOAD',
    MEDIA_PLAY: 'MEDIA_PLAY',
    MEDIA_PAUSE: 'MEDIA_PAUSE',
    MEDIA_SEEK: 'MEDIA_SEEK',
    MEDIA_SET_VOLUME: 'MEDIA_SET_VOLUME',
    MEDIA_DESTROY: 'MEDIA_DESTROY',
    MEDIA_SET_VISIBLE: 'MEDIA_SET_VISIBLE',
    MEDIA_SET_DEVICE_CONTROL: 'MEDIA_SET_DEVICE_CONTROL',
    // editor (worker → host: Inspector 用スキーマ報告。capability 不要)
    EDITOR_SCHEMA: 'EDITOR_SCHEMA',
    // core
    CMD_GRIP: 'CMD_GRIP',
    CMD_RIDE: 'CMD_RIDE',
    CMD_LOG: 'CMD_LOG',
    CMD_ABORT: 'CMD_ABORT',
    CMD_READY: 'CMD_READY',
    CMD_INIT_FAILED: 'CMD_INIT_FAILED',
} as const;
export type CommandType = (typeof CommandType)[keyof typeof CommandType];

/** Host → Guest (Worker) イベント。 */
export const HostEventType = {
    EVT_LIFECYCLE_INIT: 'EVT_LIFECYCLE_INIT',
    EVT_LIFECYCLE_TICK: 'EVT_LIFECYCLE_TICK',
    EVT_INPUT: 'EVT_INPUT',
    EVT_CUSTOM: 'EVT_CUSTOM',
    EVT_ENTITY_WATCH: 'EVT_ENTITY_WATCH',
    EVT_RPC_RESPONSE: 'EVT_RPC_RESPONSE',
    EVT_SCENE_ENTITY_UPDATED: 'EVT_SCENE_ENTITY_UPDATED',
    EVT_NETWORK_BROADCAST: 'EVT_NETWORK_BROADCAST',
    EVT_PLAYER_JOINED: 'EVT_PLAYER_JOINED',
    EVT_PLAYER_LEFT: 'EVT_PLAYER_LEFT',
    EVT_PLAYER_CURSOR_MOVED: 'EVT_PLAYER_CURSOR_MOVED',
    EVT_MEDIA_ENDED: 'EVT_MEDIA_ENDED',
    EVT_MEDIA_ERROR: 'EVT_MEDIA_ERROR',
    EVT_MEDIA_LOADED: 'EVT_MEDIA_LOADED',
    EVT_MEDIA_TIME_UPDATE: 'EVT_MEDIA_TIME_UPDATE',
    EVT_MEDIA_STATE: 'EVT_MEDIA_STATE',
    EVT_UI_ACTION: 'EVT_UI_ACTION',
    EVT_SURFACE_STATE: 'EVT_SURFACE_STATE',
} as const;
export type HostEventType = (typeof HostEventType)[keyof typeof HostEventType];

/** EVT_INPUT に乗る入力サブイベント。 */
export const InputEventType = {
    MOUSE_MOVE: 'MOUSE_MOVE',
    MOUSE_DOWN: 'MOUSE_DOWN',
    MOUSE_UP: 'MOUSE_UP',
    KEY_DOWN: 'KEY_DOWN',
    KEY_UP: 'KEY_UP',
    CONTEXT_MENU: 'CONTEXT_MENU',
    SCROLL: 'SCROLL',
    RESIZE: 'RESIZE',
    CURSOR_STYLE: 'CURSOR_STYLE',
} as const;
export type InputEventType = (typeof InputEventType)[keyof typeof InputEventType];
