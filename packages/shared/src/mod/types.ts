// entities.ts から直接 import する（index.ts の barrel は schemas/* の zod スキーマを抱えており、
// 経由すると SDK 側の型定義バンドル生成が大幅に遅くなるため避ける。entities.ts 参照）。
// feeds.ts は型だけを取る（値を取ると core-components の zod まで Worker に入る）
import type { FeedItems } from '../feed/feeds';
import type { ComponentInstance, CursorPosition, EntityPatchPayload, User } from './entities';
import type { UbiErrorCode } from './errors';
import type { VNode } from './vnode';

/** Ubi.feed が返す形。SDK が mod に見せるため、ここからも出す（中身は feed/feeds.ts） */
export type { FeedItems, LivelyInstance } from '../feed/feeds';

// feed/feeds.ts の FeedName・FeedItem と同じもの（types.test.ts が確かめる）。FeedName は core-components の名前の
// 再エクスポートで、SDK の型定義バンドル（dts-bundle-generator）が辿れずに落とすため、FeedItems から組み立て直す。
/** フィードの名前（`'instances.lively'` など） */
export type ModFeedName = keyof FeedItems;
/** フィードの 1 件の形 */
export type ModFeedItem<N extends ModFeedName = ModFeedName> = FeedItems[N];

/**
 * ペイロードマップから判別可能ユニオン型（Discriminated Union）を生成する。
 *
 * - **送信側**: `sendToHost<TMap>('TYPE', data)` — K が推論され payload が型安全に制約される
 * - **受信側**: `onMessage(msg: ModWorkerMessage<TMap>)` — `msg.type` で switch すると payload が自動で絞り込まれる
 *
 * @example
 * ```ts
 * type PenPayloads = {
 *     DRAWING_UPDATE: { points: Array<[number, number, number]> };
 *     STROKE_COMPLETE: { points: Array<[number, number, number]> };
 * };
 * // 送信
 * Ubi.network.sendToHost<PenPayloads>('DRAWING_UPDATE', { points: [...] });
 * // 受信（判別可能ユニオン）
 * type PenMsg = ModWorkerMessage<PenPayloads>;
 * ```
 */
export type ModWorkerMessage<TPayloadMap extends Record<string, unknown> = Record<string, unknown>> = {
    [K in keyof TPayloadMap & string]: { type: K; payload: TPayloadMap[K] };
}[keyof TPayloadMap & string];
// TODO: Ideally, we should move the base types out of index.ts into, e.g., 'schemas' or 'types.ts' in shared root.

// ============================================
// Ubichill Mod Protocol v3
//
// 【設計原則】
//  - Mod (Worker) は UI を持たない。描画はすべて Host (React) が担う。
//  - データのやり取りはシリアライズ可能な純粋なオブジェクトのみ。
//  - API は「状態の宣言」ベース。DOM操作のような命令的APIは禁止。
//  - 将来の Wasm/SharedArrayBuffer 移行を見越してデータ設計する。
// ============================================

// ============================================
// §1. Guest → Host: コマンド (RPC)
//
// 命名規則: <NAMESPACE>_<VERB>
//   - 戻り値あり (RPC): id フィールドに一意なリクエストIDを付与
//   - 戻り値なし (Fire & Forget): id フィールドなし
// ============================================

/**
 * Ubi.world.getEntity(id) → ComponentInstance | null
 * 指定IDのエンティティを取得します。
 */
export type CmdSceneGetEntity = {
    type: 'SCENE_GET_ENTITY';
    payload: { id: string };
    id: string; // RPC
};

/**
 * Ubi.world.createEntity(entity) → string (作成されたエンティティのID)
 * 新しいエンティティをワールドに作成します。
 */
export type CmdSceneCreateEntity = {
    type: 'SCENE_CREATE_ENTITY';
    payload: { entity: Omit<ComponentInstance, 'id'> };
    id: string; // RPC
};

/**
 * Ubi.world.updateEntity(id, patch) → void
 * エンティティの状態を宣言的に更新します。
 * ※ DOM操作ではなく「状態の宣言」として設計
 */
export type CmdSceneUpdateEntity = {
    type: 'SCENE_UPDATE_ENTITY';
    payload: { id: string; patch: EntityPatchPayload };
    id: string; // RPC
};

/**
 * Ubi.world.destroyEntity(id) → void
 * エンティティを削除します。
 */
export type CmdSceneDestroyEntity = {
    type: 'SCENE_DESTROY_ENTITY';
    payload: { id: string };
    id: string; // RPC
};

/**
 * Ubi.world.subscribeEntity(id) → (購読開始、以降 EVT_SCENE_ENTITY_UPDATED が届く)
 * Fire & Forget: エンティティ更新の購読を開始します。
 */
export type CmdSceneSubscribeEntity = {
    type: 'SCENE_SUBSCRIBE_ENTITY';
    payload: { id: string };
};

/**
 * Ubi.world.unsubscribeEntity(id)
 * Fire & Forget: エンティティ更新の購読を解除します。
 */
export type CmdSceneUnsubscribeEntity = {
    type: 'SCENE_UNSUBSCRIBE_ENTITY';
    payload: { id: string };
};

/**
 * Worker が初期化完了したことを Host に通知します。
 * Host はこれを受信してイベントキューのフラッシュを行います。
 * Fire & Forget (id なし)
 */
export type CmdReady = {
    type: 'CMD_READY';
    /**
     * mod をビルドした SDK のプロトコルバージョン。Host はこれと自分の版を突き合わせ、
     * 非互換なら診断を出す。旧世代 SDK は payload 自体を送らない（Host 側で 0 扱い）。
     */
    payload?: { protocolVersion: number };
};

/**
 * Worker の初期化が失敗したことを Host に通知します (構文エラー / 例外など)。
 * Host はこれを受信してローディング状態を解除し、エラーを記録します。
 * Fire & Forget (id なし)
 */
export type CmdInitFailed = {
    type: 'CMD_INIT_FAILED';
    payload: { error: string };
};

/**
 * Ubi.log(message, level?)
 * Fire & Forget: mod Worker からホストへログを転送する。
 * capability 宣言不要（常に許可）。
 */
export type CmdLog = {
    type: 'CMD_LOG';
    payload: { level: 'debug' | 'info' | 'warn' | 'error'; message: string };
};

/**
 * Worker 起動時に Ubi.state の定義から導出した「エディタ Inspector 用スキーマ」を
 * Host に報告する。Host はこれを componentType ごとに保持し、World エディタの
 * Inspector が型付き入力（配列の追加/削除含む）を描画するのに使う。
 * capability 宣言不要（常に許可）。schema は DataFields 互換の緩い形で運ぶ。
 */
export type CmdEditorSchema = {
    type: 'EDITOR_SCHEMA';
    payload: { componentType: string; schema: Record<string, unknown> };
};

/**
 * Ubi.network.sendToHost(type, data)
 * Fire & Forget: 自分の Host (React) にだけメッセージを送ります。
 * 他のユーザーには届きません。onMessage ハンドラで受け取ります。
 */
export type CmdNetworkSendToHost = {
    type: 'NETWORK_SEND_TO_HOST';
    payload: { type: string; data: unknown };
};

/**
 * Ubi.network.broadcast(type, data)
 * Fire & Forget: ワールド内の全ユーザーに揮発性データを送ります。
 * DB には保存されません。他ユーザーの Worker に ECS イベントとして届きます。
 * capability: 'event:broadcast' が必要です。
 */
export type CmdNetworkBroadcast = {
    type: 'NETWORK_BROADCAST';
    payload: { type: string; data: unknown };
};

/**
 * emit の配送先を Entity の階層で決めるときの範囲。
 * - 'siblings':  同じ parent を持つ別 Entity の Component
 * - 'parent':    自 Entity の親 Entity の Component
 * - 'children':  自 Entity の直接の子 Entity の Component
 * - 'subtree':   自 Entity + 子孫の全 Component
 * - 'world':     全 Worker
 * - 'referrers': 参照フィールドで自分を指している Component（参照の向きと逆に返事をする）
 */
export type EmitScope = 'siblings' | 'parent' | 'children' | 'subtree' | 'world' | 'referrers';

/**
 * emit の配送先。階層の範囲（`scope`）か、自分の参照フィールドの名前（`ref`）のどちらか 1 つ。
 * `ref` は作者が Inspector で配線した Entity にだけ届き、フィールドが `component` を宣言していればその型に絞る。
 */
export type EmitRoute = { scope: EmitScope; ref?: never } | { ref: string; scope?: never };

/**
 * Ubi.event.emit(type, data, { scope | ref, targetType })
 * Fire & Forget: 同 tab 内の他 Worker に Component type フィルタ付きで type 付きイベントを送る。
 * 受信側は WorkerEvent として届く。capability: 'event:emit' が必要。
 */
export type CmdEventEmit = {
    type: 'EVENT_EMIT';
    payload: EmitRoute & {
        type: string;
        data: unknown;
        /** 受信側 Component type フィルタ ("modId:componentName")。省略時は配送先の全 Component。 */
        targetType?: string;
    };
};

/**
 * Ubi.ui.showToast(text)
 * Fire & Forget: 画面にトースト通知を表示します。
 */
export type CmdUiShowToast = {
    type: 'UI_SHOW_TOAST';
    payload: { text: string };
};

/**
 * Ubi.ui.render(factory, targetId?)
 * Fire & Forget: Worker が描画したい VNode ツリーを Host に送る。
 * Host は VNodeRenderer で実 DOM に変換して Shadow DOM に注入する。
 * vnode が null の場合はアンマウント。
 */
export type CmdUiRender = {
    type: 'UI_RENDER';
    payload: { targetId: string; vnode: VNode | null };
};

/** `Ubi.fetch` の本文の受け取り方。 */
export type FetchResponseType = 'text' | 'arrayBuffer';

/** Ubi.fetch() / onFetch ハンドラー共通のリクエストオプション */
export type FetchOptions = {
    method?: 'GET' | 'HEAD' | 'POST' | 'PUT' | 'DELETE' | 'PATCH';
    headers?: Record<string, string>;
    /** バイト列は Host へコピーして渡す（呼び出し側のバッファは使い続けられる）。 */
    body?: string | ArrayBuffer | Uint8Array;
    /** 既定は `'text'`。`'arrayBuffer'` ならコピーせずに Worker へ移す。 */
    responseType?: FetchResponseType;
    /** 本文の上限（byte）。超えたら読み込みを止める。既定と上限は `FETCH_LIMITS`。 */
    maxBytes?: number;
    /** ドメイン承認の待ち時間も含めた制限時間（ms）。既定と上限は `FETCH_LIMITS`。 */
    timeoutMs?: number;
};

/** Host が合成した失敗（ドメイン拒否・制限時間・サイズ超過など）の理由。 */
export type FetchError = {
    code: UbiErrorCode;
    message: string;
};

/** Ubi.fetch() / onFetch ハンドラー共通のレスポンス型 */
export type FetchResult<TBody extends string | ArrayBuffer = string> = {
    ok: boolean;
    status: number;
    statusText: string;
    headers: Record<string, string>;
    /** リダイレクト後の最終 URL。Host が通信しなかった失敗では無い。 */
    url?: string;
    /** Host が合成した失敗のとき理由が入る。サーバーの HTTP エラー（404 等）では無い。 */
    error?: FetchError;
    body: TBody;
};

/**
 * Ubi.fetch(url, options) → FetchResult
 * ユーザーが許可したドメイン（と自分のアセット・名前空間）へ HTTP リクエストを送る。
 * URL の検証とドメイン承認は Host 側で行う。
 */
export type CmdNetworkFetch = {
    type: 'NETWORK_FETCH';
    payload: { url: string; options?: FetchOptions };
    id: string; // RPC
};

/**
 * Ubi.asset.bytes(path) → ArrayBuffer
 * mod に同梱したアセットを読む。Host は manifest の integrity と照合してから渡す。
 */
export type CmdAssetLoad = {
    type: 'ASSET_LOAD';
    payload: { path: string };
    id: string; // RPC
};

/**
 * Ubi.identity.token(audience) → RpcIdentityTokenResult
 * 外部サービス（audience のオリジン）へ渡すサービストークンを受け取る。
 * Host は audience をドメイン承認と同じ規則で確かめてから、Ubichill のサーバーに発行を依頼する。
 */
export type CmdIdentityToken = {
    type: 'IDENTITY_TOKEN';
    payload: { audience: string };
    id: string; // RPC
};

/**
 * 実行中の RPC（fetch・アセット読み込み）を取り消す。Fire & Forget。
 * Host は該当リクエストの通信を止め、結果を返さない。
 */
export type CmdAbort = {
    type: 'CMD_ABORT';
    payload: { requestId: string };
};

/**
 * Ubi.world.queryEntities(type) → ComponentInstance[]
 * 指定タイプのエンティティを一括取得します。
 */
export type CmdSceneQueryEntities = {
    type: 'SCENE_QUERY_ENTITIES';
    payload: { entityType: string };
    id: string; // RPC
};

/**
 * Canvas に描画するストロークデータ。
 * points: [x, y, pressure] の配列。
 */
export type CanvasStrokeData = {
    points: Array<[number, number, number]>;
    color: string;
    size: number;
    /**
     * `'erase'` はなぞった部分の、それまでに描いた線を消す（`color` は使わない）。
     * 消すのも 1 本のストロークなので、描いた順に重ねれば誰の画面でも同じ結果になる。省略時は `'draw'`。
     */
    mode?: 'draw' | 'erase';
};

/** shape === 'custom' 時の塗りつぶしパス定義 */
export type CanvasCursorPathFill = { d: string; fill: string };
/** shape === 'custom' 時の輪郭パス定義 */
export type CanvasCursorPathStroke = { d: string; stroke: string; lineWidth: number };

/**
 * Canvas に描画するカーソルデータ。
 *
 * shape === 'custom' の場合、modが pathFills / pathStrokes に
 * SVG path d 属性文字列でカーソル形状を定義する。
 * 座標原点はカーソル先端。rotation で回転を指定できる。
 */
export type CanvasCursorData = {
    x: number;
    y: number;
    color: string;
    size: number;
    /** カーソル形状。'custom' はmod定義パス、省略時は円形 */
    shape?: 'circle' | 'custom';
    /** shape === 'custom' 時の回転角（ラジアン） */
    rotation?: number;
    /** shape === 'custom' 時の塗りつぶしパス群（座標原点 = カーソル先端） */
    pathFills?: CanvasCursorPathFill[];
    /** shape === 'custom' 時の輪郭パス群 */
    pathStrokes?: CanvasCursorPathStroke[];
};

/**
 * Ubi.canvas.frame(targetId, { activeStroke, cursors })
 * Fire & Forget: ホストに毎フレームのキャンバス描画状態を送信する。
 * ホスト側で永続レイヤー + アクティブストローク + 全カーソルを合成して描画する。
 *
 * `cursors` は配列。自分 + リモート (= 他ユーザーが保持しているペン等) を一度に渡す。
 */
export type CmdCanvasFrame = {
    type: 'CANVAS_FRAME';
    payload: {
        targetId: string;
        activeStroke: CanvasStrokeData | null;
        cursors: CanvasCursorData[];
    };
};

/**
 * Ubi.canvas.commitStroke(targetId, stroke)
 * Fire & Forget: 完成ストロークをホストの永続レイヤーへコミットする。
 */
export type CmdCanvasCommitStroke = {
    type: 'CANVAS_COMMIT_STROKE';
    payload: {
        targetId: string;
        stroke: CanvasStrokeData;
    };
};

/**
 * Ubi.canvas.replaceStrokes(targetId, strokes)
 * Fire & Forget: 永続レイヤーを消し、渡したストロークをこの順で描き直す。
 * 消すストローク（mode: 'erase'）は重ねる順で結果が変わるので、mod が順番を正したいときに使う。
 */
export type CmdCanvasReplaceStrokes = {
    type: 'CANVAS_REPLACE_STROKES';
    payload: {
        targetId: string;
        strokes: CanvasStrokeData[];
    };
};

// ─── Surface (描く面) ──────────────────────────────────────────────────────

/**
 * 描く面を動かすかどうか（Host が決める）。
 * - `running`: 毎フレーム描く
 * - `still`:   動きを減らす設定（OS の prefers-reduced-motion など）。止まった 1 枚だけ描く
 * - `paused`:  見えていない（タブが裏・面が画面の外）。描かない
 */
export type SurfaceActivity = 'running' | 'still' | 'paused';

/** 画面上の面の位置と大きさ（ビューポートの CSS px）。 */
export type SurfaceRect = { x: number; y: number; width: number; height: number };

/** Host が決めた描く面の状態。開いたときと、変わったときに届く。 */
export type SurfaceState = {
    /** 面の識別子（Host が決める。今は 1 つの Component に 1 つ） */
    surfaceId: string;
    /** 描画バッファの画素数。Host が箱の大きさ × devicePixelRatio に上限を掛けて決め、SDK が canvas に設定する */
    width: number;
    height: number;
    /** 面の CSS の大きさ（px） */
    cssWidth: number;
    cssHeight: number;
    /** 画面上の面。ポインタ（ビューポートの座標）を面の座標に直すのに使う */
    rect: SurfaceRect;
    activity: SurfaceActivity;
};

/**
 * Ubi.surface.open() → RpcSurfaceOpenResult
 * Component の箱に描く面（`<canvas>`）を置いてもらい、`OffscreenCanvas` を受け取る。1 つの Component に 1 つ。
 */
export type CmdSurfaceOpen = {
    type: 'SURFACE_OPEN';
    payload: Record<string, never>;
    id: string; // RPC
};

// ─── Feed / Portal Commands (Guest → Host) ──────────────────────────────────

/**
 * Ubi.feed.read(name, { limit }) → RpcFeedReadResult
 * 本体が配るフィード（docs/design/feeds.md）を読む。Worker は信頼しないので、Host が名前（mod が読める公開のフィードか）を確かめ、
 * 件数を 1〜フィードの上限に収める。
 */
export type CmdFeedRead = {
    type: 'FEED_READ';
    payload: { name: string; limit?: number };
    id: string; // RPC
};

/**
 * Ubi.portal.open(instanceId, { label }) → void
 * 見る人に、このサーバーのほかのインスタンスへ移るかを尋ねる（本体が確かめる画面を出す）。移らずに流れが終わったら応答する。
 * 移ったときは今のインスタンスを出て Worker も止まるので、応答は届かない。インスタンスの `portal:open`（部屋にポータルを置く）とは別。
 */
export type CmdPortalTravel = {
    type: 'PORTAL_TRAVEL';
    payload: { instanceId: string; label?: string };
    id: string; // RPC
};

// ─── Media Commands (Guest → Host) ──────────────────────────────────────────

/** Host がメディアを読み込む方式。provider 固有の概念は持たない。 */
export type MediaSourceType = 'hls' | 'file' | 'auto';

/** 再生元。id は同じメディアを複数 client で照合する安定識別子。 */
export interface MediaSource {
    url: string;
    type?: MediaSourceType;
    id?: string;
}

/** 画像を表示するか、音声としてバックグラウンド再生するか。 */
export type MediaPresentation = 'audio' | 'video';

/** local=この client のみ、shared=同じワールドインスタンスで正規タイムラインを共有。 */
export type MediaSyncMode = 'local' | 'shared';

/** 新しいオブジェクト形式の Ubi.media.load() 引数。 */
export interface MediaLoadOptions {
    source: MediaSource;
    targetId?: string;
    presentation?: MediaPresentation;
    sync?: MediaSyncMode;
    deviceControl?: boolean;
}

export type MediaStatus =
    | 'idle'
    | 'loading'
    | 'ready'
    | 'playing'
    | 'paused'
    | 'buffering'
    | 'seeking'
    | 'ended'
    | 'error';

export interface MediaTimeRange {
    start: number;
    end: number;
}

/** mod へ公開する構造化エラー。 */
export interface MediaError {
    code: string;
    message: string;
    fatal: boolean;
}

/** loadedmetadata 時点で確定したメタデータ。live の duration は null。 */
export interface MediaMetadata {
    duration: number | null;
    videoWidth: number;
    videoHeight: number;
    isLive: boolean;
    seekable: MediaTimeRange[];
}

export type MediaTimelinePhase = 'paused' | 'playing' | 'ended';

/** Server が revision と server time を付与する正規再生タイムライン。 */
export interface MediaTimeline {
    sessionId: string;
    mediaId: string;
    phase: MediaTimelinePhase;
    anchorTime: number;
    anchorServerTime: number;
    playbackRate: number;
    duration: number | null;
    revision: number;
    updatedBy: string;
}

/** Client から Server へ送る意図。Server は時刻と revision を決める。 */
export interface MediaTimelineIntent {
    sessionId: string;
    mediaId: string;
    action: 'load' | 'play' | 'pause' | 'seek' | 'ended' | 'metadata';
    position?: number;
    duration?: number | null;
    playbackRate?: number;
    expectedRevision?: number;
}

export type MediaTimelineResult =
    | { success: true; timeline: MediaTimeline | null; serverTime: number }
    | { success: false; error: string; timeline: MediaTimeline | null; serverTime: number };

/** Host 側の単一状態機械から mod へ通知するスナップショット。 */
export interface MediaState {
    targetId: string;
    loadId: string | null;
    source: MediaSource | null;
    presentation: MediaPresentation;
    sync: MediaSyncMode;
    status: MediaStatus;
    currentTime: number;
    /** shared 再生での Server 正規位置。local では null。 */
    timelineTime: number | null;
    duration: number | null;
    playbackRate: number;
    volume: number;
    muted: boolean;
    isLive: boolean;
    seekable: MediaTimeRange[];
    buffered: MediaTimeRange[];
    error: MediaError | null;
    timeline: MediaTimeline | null;
    /** Host がこの snapshot を観測した epoch milliseconds。 */
    observedAt: number;
}

/**
 * Ubi.media.load({ source, targetId?, presentation?, sync? })
 * Host に指定 source を読み込ませ、SDK は照合用 loadId を返す。
 *
 * source.type は「読み込み方式」(輸送層) を指定する。'hls' なら Hls.js、
 * 'video' ならネイティブ、'auto' は URL から自動判定。
 *
 * presentation は「提示方法」(音声/動画) を指定する。デバイス由来の再生操作と
 * バックグラウンド再生の既定挙動を決める（省略時は 'video'）。
 *   - 'audio': 音声。デバイス操作を既定で許可し、バックグラウンドでも再生を継続する。
 *   - 'video': 動画。デバイス操作は明示許可（setDeviceControl）までロックする。
 *
 * capability: 'media:control' が必要。
 */
export type CmdMediaLoad = {
    type: 'MEDIA_LOAD';
    payload: {
        targetId: string;
        /** @deprecated source.url を使用する。旧 Host 互換のため SDK v3 も送信する。 */
        url: string;
        /** @deprecated source.type を使用する。 */
        mediaType?: 'hls' | 'video' | 'auto';
        /** @deprecated presentation を使用する。 */
        kind?: 'audio' | 'video';
        /** 新 API。旧 Host 互換のため url/mediaType/kind も同時に送る。 */
        source?: MediaSource;
        presentation?: MediaPresentation;
        loadId?: string;
        sync?: MediaSyncMode;
        deviceControl?: boolean;
    };
};

/** Ubi.media.play(targetId?) — 再生開始 */
export type CmdMediaPlay = { type: 'MEDIA_PLAY'; payload: { targetId: string } };

/** Ubi.media.pause(targetId?) — 一時停止 */
export type CmdMediaPause = { type: 'MEDIA_PAUSE'; payload: { targetId: string } };

/** Ubi.media.seek(time, targetId?) — 再生位置を指定秒へ移動 */
export type CmdMediaSeek = { type: 'MEDIA_SEEK'; payload: { targetId: string; time: number } };

/** Ubi.media.setVolume(volume, targetId?) — 音量設定 (0–1) */
export type CmdMediaSetVolume = { type: 'MEDIA_SET_VOLUME'; payload: { targetId: string; volume: number } };

/** Ubi.media.destroy(targetId?) — メディア要素を解放 */
export type CmdMediaDestroy = { type: 'MEDIA_DESTROY'; payload: { targetId: string } };

/** Ubi.media.setVisible(visible, targetId?) — video 要素の表示/非表示 */
export type CmdMediaSetVisible = { type: 'MEDIA_SET_VISIBLE'; payload: { targetId: string; visible: boolean } };

/**
 * Ubi.media.setDeviceControl(enabled, targetId?) — デバイス由来の再生操作の許可。
 *
 * enabled=false（既定）: OS メディアキー / ロック画面 / PiP / リモート再生からの
 *   再生・一時停止を無効化し、再生制御をmod命令（Ubi.media.play/pause）のみに限定する。
 * enabled=true: デバイス操作と PiP を解放する（modが明示的に許可した場合のみ）。
 */
export type CmdMediaSetDeviceControl = {
    type: 'MEDIA_SET_DEVICE_CONTROL';
    payload: { targetId: string; enabled: boolean };
};

/**
 * Ubi.grip.exclusive() が hold/release/setHover の変化をホストに通知する。
 * Fire & Forget: capability 不要。
 *
 * action:
 *  'hold'     — エンティティを持った。offset/slot でカーソル追従を開始する。
 *  'release'  — エンティティを離した。カーソル追従を終了する。
 *  'setHover' — ホバー時・保持時の CSS cursor style を設定する。
 */
export type CmdGrip = {
    type: 'CMD_GRIP';
    payload:
        | {
              action: 'hold';
              /** 保持する ComponentInstance ID */
              entityId: string;
              /** カーソル位置からの X オフセット (px)。負値は左寄り */
              offsetX: number;
              /** カーソル位置からの Y オフセット (px) */
              offsetY: number;
              /**
               * スロット名。現在は 'default' のみ実装。
               * 将来: 'right-hand' / 'left-hand' でアバターアタッチポイント対応。
               */
              slot: string;
              /** 同期範囲。share: 'local' ならホストは lockedBy パッチを送らない */
              share: 'local' | 'presence' | 'persistent';
          }
        | {
              action: 'release';
              entityId: string;
              /**
               * hold 時と同じ share。Host は share='persistent' のときだけ
               * lockedBy / data.isHeld / data.heldOffset / user.heldEntityId のクリアを永続化する。
               * (これがないと local/presence の grip が他人の persistent hold を吹き飛ばす)
               */
              share: 'local' | 'presence' | 'persistent';
              /** 離した際の着地X座標（指定があればマウス座標より優先される） */
              dropX?: number;
              /** 離した際の着地Y座標（指定があればマウス座標より優先される） */
              dropY?: number;
          }
        | { action: 'setHover'; cursor: string; heldCursor: string };
};

/**
 * `Ubi.ride` プリミティブがホストへ送るコマンド。
 * Fire & Forget: capability 不要。
 *
 * action:
 *  'mount'    — Entity に乗った。ホストはこのユーザーの操作方式をキーボード移動 +
 *               カメラ追従に切り替え、既に乗っていた乗り物があれば自動で降ろす。
 *  'dismount' — 降りた。マウス追従の操作方式に戻す。
 */
export type CmdRide = {
    type: 'CMD_RIDE';
    payload: { action: 'mount'; entityId: string } | { action: 'dismount'; entityId: string };
};

/** Guest → Host コマンドのユニオン型 */
export type ModGuestCommand =
    | CmdReady
    | CmdInitFailed
    | CmdLog
    | CmdEditorSchema
    | CmdSceneGetEntity
    | CmdSceneCreateEntity
    | CmdSceneUpdateEntity
    | CmdSceneDestroyEntity
    | CmdSceneSubscribeEntity
    | CmdSceneUnsubscribeEntity
    | CmdSceneQueryEntities
    | CmdCanvasFrame
    | CmdCanvasCommitStroke
    | CmdCanvasReplaceStrokes
    | CmdSurfaceOpen
    | CmdFeedRead
    | CmdPortalTravel
    | CmdNetworkSendToHost
    | CmdNetworkBroadcast
    | CmdEventEmit
    | CmdUiShowToast
    | CmdUiRender
    | CmdNetworkFetch
    | CmdAssetLoad
    | CmdIdentityToken
    | CmdAbort
    | CmdMediaLoad
    | CmdMediaPlay
    | CmdMediaPause
    | CmdMediaSeek
    | CmdMediaSetVolume
    | CmdMediaDestroy
    | CmdMediaSetVisible
    | CmdMediaSetDeviceControl
    | CmdGrip
    | CmdRide;

/** 後方互換エイリアス */
export type ModCommand = ModGuestCommand;

// ============================================
// §2. Host → Guest: イベント
//
// 命名規則: EVT_<NAMESPACE>_<EVENT_NAME>
//
// VRChat Udon の「Player Events」に相当。
// mod開発者はこれらをリスナー登録して処理します。
// ============================================

/**
 * [Lifecycle] modの初期化完了時に Worker へ送られるイベント。
 * 初期化後は Ubi.worldId / Ubi.myUserId / Ubi.modId / Ubi.entityId で参照可能。
 *
 * Worker 1 個 = 1 Component インスタンス。
 * - `componentInstanceId`: 自 Worker を識別する flat ID。`Ubi.componentInstanceId` として公開。
 * - `entityId`: 自 Worker が乗っている GameObject の id。`Ubi.entityId` として公開。
 * - `componentType`: 自 Worker の Component 型 (`modId:componentName`)。
 *
 * @param worldId              所属ワールドのID
 * @param myUserId             自分のユーザーID
 * @param code                 実行するmodコード (Sandbox内部のみ)
 * @param componentInstanceId  Worker 識別用 flat ID (オプション、singleton 等で未設定)
 * @param entityId             GameObject id (オプション)
 * @param componentType        Component 型名 (オプション)
 */
export type EvtLifecycleInit = {
    type: 'EVT_LIFECYCLE_INIT';
    payload: {
        /**
         * Host(Sandbox) のプロトコルバージョン。Guest(SDK) はこれと自分の版を突き合わせ、
         * Host が古すぎる場合に警告する。旧世代 Host は送らない（Guest 側で 0 扱い）。
         */
        protocolVersion?: number;
        worldId: string;
        myUserId: string;
        code: string;
        modId?: string;
        /** Worker 識別用 flat ID (旧 entityId)。 */
        componentInstanceId?: string;
        /** 自 Worker が乗っている Entity (GameObject) の id。 */
        entityId?: string;
        componentType?: string;
        modBase?: string;
        watchEntityTypes?: string[];
        /**
         * mod が `watchEntityTypes` で宣言したコンポーネント型の、Worker 起動時点でのスナップショット。
         * SDK がmodコード実行前に state.local へ同期反映するため、
         * 遅れて入室したユーザーでも初期値が揃った状態でmodが立ち上がる。
         *
         * Worker 互換 view（flat ComponentInstance）として渡る。
         */
        initialEntities?: ComponentInstance[];
        /**
         * Host環境がタッチ/ペン等の低精度ポインタ (`matchMedia('(pointer: coarse)')`) かどうか。
         * `Ubi.hasCoarsePointer` として公開し、mod がスマホ向けの入力UI（仮想パッド等）を
         * 出し分けるためのヒントに使う。ユーザー環境依存のUAスニッフィングではなく
         * ブラウザの pointer メディア特性に基づく判定。
         */
        hasCoarsePointer?: boolean;
    };
};

/**
 * [Lifecycle] 毎フレーム (requestAnimationFrame相当) に Worker へ送られるイベント。
 * Ubi.registerSystem(fn) で登録した System が deltaTime を受け取る。
 *
 * @param deltaTime  前フレームからの経過時間 (ms)
 */
export type EvtLifecycleTick = {
    type: 'EVT_LIFECYCLE_TICK';
    payload: { deltaTime: number };
};

/**
 * [Player] ユーザーが入室したとき。
 * ECS System の events に EcsEventType.PLAYER_JOINED として届く。
 *
 * @param user  入室したユーザーの情報
 */
export type EvtPlayerJoined = {
    type: 'EVT_PLAYER_JOINED';
    payload: { user: User };
};

/**
 * [Player] ユーザーが退室したとき。
 * ECS System の events に EcsEventType.PLAYER_LEFT として届く。
 *
 * @param userId  退室したユーザーのID
 */
export type EvtPlayerLeft = {
    type: 'EVT_PLAYER_LEFT';
    payload: { userId: string };
};

/**
 * [Player] ユーザーのカーソルが移動したとき。
 * ECS System の events に EcsEventType.PLAYER_CURSOR_MOVED として届く。
 *
 * @param userId    移動したユーザーのID
 * @param position  新しいカーソル位置 {x, y}
 */
export type EvtPlayerCursorMoved = {
    type: 'EVT_PLAYER_CURSOR_MOVED';
    payload: { userId: string; position: CursorPosition };
};

/**
 * [Scene] 購読中のエンティティが更新されたとき。
 * ECS System の events に EcsEventType.ENTITY_UPDATED として届く。
 * ※ Ubi.world.subscribeEntity() で購読したエンティティのみ届く
 *
 * @param entity  更新後のエンティティの完全なスナップショット
 */
export type EvtSceneEntityUpdated = {
    type: 'EVT_SCENE_ENTITY_UPDATED';
    payload: { entity: ComponentInstance };
};

/**
 * [RPC] コマンドへのレスポンス (内部用)
 * mod開発者が直接扱うことはありません。
 * Promise のresolve/rejectに自動的に変換されます。
 */
export type EvtRpcResponse = {
    type: 'EVT_RPC_RESPONSE';
    id: string;
    success: boolean;
    data?: unknown;
    error?: string;
    /** 失敗理由の machine-readable code。SDK が UbiError.code に載せてmodへ伝える。 */
    errorCode?: UbiErrorCode;
};

/**
 * [Custom] Host から Worker へ任意のイベントを送る低レベル脱出口。
 * ECS System の events に { type: eventType, payload: data } として届く。
 *
 * @deprecated 通常は sendToHost / network.broadcast の逆方向通信として使わない。
 * Host → Worker の型安全な通信 API が整備されるまでの暫定手段。
 * 現在は avatar:lock の送信にのみ使用。watchEntityTypes には EVT_ENTITY_WATCH を使うこと。
 */
export type EvtCustom = {
    type: 'EVT_CUSTOM';
    payload: { eventType: string; data: unknown };
};

/**
 * [Scene] watchEntityTypes で監視中のエンティティが作成・更新されたとき。
 * ECS System の events に { type: 'entity:<entityType>', payload: entity } として届く。
 *
 * GenericModHost が WorkerModDefinition.watchEntityTypes と照合し自動送信する。
 * EVT_CUSTOM に代わる型安全な watchEntityTypes 専用イベント。
 */
export type EvtEntityWatch = {
    type: 'EVT_ENTITY_WATCH';
    payload: {
        entityType: string;
        entity: ComponentInstance;
    };
};

/**
 * [Network] 他ユーザーの Worker が Ubi.network.broadcast() で送ったデータ。
 * ECS System の events に { type: broadcastType, payload: { userId, data } } として届く。
 */
export type EvtNetworkBroadcast = {
    type: 'EVT_NETWORK_BROADCAST';
    payload: { userId: string; type: string; data: unknown };
};

/**
 * [UI] レンダリングされた UI 要素をユーザーが操作したとき（onUbi* ハンドラー起動）。
 * Host から Worker へ送られ、UbiSDK が jsx-runtime の _callHandler(index) を呼ぶ。
 */
export type EvtUiAction = {
    type: 'EVT_UI_ACTION';
    payload: {
        /** UI_RENDER 時に指定した targetId */
        targetId: string;
        /** jsx-runtime が '__h{n}' として埋め込んだインデックス */
        handlerIndex: number;
        /** DOM イベント名（'click', 'input' 等） */
        eventType: string;
        /** イベント詳細（CustomEvent.detail 相当）*/
        detail?: unknown;
    };
};

// ============================================
// §2.1 入力イベント (Host が毎フレーム全 Worker へ配信)
// ============================================

/**
 * マウス移動データ。
 * x/y はワールド座標（clientX + scrollLeft）。
 * viewportX/viewportY はビューポート座標（clientX/clientY）。
 */
export type InputMouseMoveData = {
    x: number;
    y: number;
    viewportX: number;
    viewportY: number;
    buttons: number;
    /** 発生元デバイス（PointerEvent.pointerType）。「書く」ペンと「持つ」タッチ/マウスをmod側で区別するために使う。 */
    pointerType: 'mouse' | 'pen' | 'touch';
};
/**
 * マウスボタン押下データ。
 * x/y はワールド座標、viewportX/viewportY はビューポート座標。
 */
export type InputMouseDownData = {
    x: number;
    y: number;
    viewportX: number;
    viewportY: number;
    button: number;
    pointerType: 'mouse' | 'pen' | 'touch';
};
/**
 * マウスボタン解放データ。
 * x/y はワールド座標、viewportX/viewportY はビューポート座標。
 */
export type InputMouseUpData = {
    x: number;
    y: number;
    viewportX: number;
    viewportY: number;
    button: number;
    pointerType: 'mouse' | 'pen' | 'touch';
};
/** キーボード押下データ */
export type InputKeyDownData = { key: string; code: string };
/** キーボード解放データ */
export type InputKeyUpData = { key: string; code: string };
/**
 * コンテキストメニュー（右クリック）データ。
 * x/y はワールド座標（clientX + scrollLeft）。
 * viewportX/viewportY はビューポート座標（clientX/clientY）。
 */
export type InputContextMenuData = { x: number; y: number; viewportX: number; viewportY: number };
/**
 * スクロールデータ。
 * x/y はスクロール量（scrollLeft/scrollTop）。
 */
export type InputScrollData = { x: number; y: number };
/** ウィンドウリサイズデータ */
export type InputResizeData = { width: number; height: number };
/** カーソルスタイルデータ */
export type InputCursorStyleData = { style: string };

/**
 * mod UI の `onUbiPointerDown` / `onUbiPointerMove` / `onUbiPointerUp` 等に渡される detail。
 *
 * 座標は「そのハンドラを付けた要素の左上を原点とするローカル座標」で、要素サイズも一緒に渡す。
 * ビューポート座標や要素の画面上の位置を mod 側が知らなくても、要素内での相対位置
 * （例: 仮想スティックの中心からのベクトル）だけで完結できるようにするため。
 *
 * タッチ/ペンは pointerdown した要素へ暗黙的にポインタキャプチャされるので、指が要素の外へ
 * 出ても pointermove / pointerup は同じ要素に届き続ける（ドラッグ操作をそのまま実装できる）。
 */
export type UiPointerActionDetail = {
    pointerType: 'mouse' | 'pen' | 'touch';
    /** 同時に触れている指を区別する id。マルチタッチの取り違えを防ぐのに使う。 */
    pointerId: number;
    /** 要素の左上を原点とするローカル座標。要素外へ出ると負値や width/height 超過になる。 */
    x: number;
    y: number;
    /** ハンドラを付けた要素の実サイズ（中心の算出などに使う）。 */
    width: number;
    height: number;
};

/** 1フレーム内の入力イベント1件 */
export type InputFrameEvent =
    | { type: 'MOUSE_MOVE'; data: InputMouseMoveData }
    | { type: 'MOUSE_DOWN'; data: InputMouseDownData }
    | { type: 'MOUSE_UP'; data: InputMouseUpData }
    | { type: 'KEY_DOWN'; data: InputKeyDownData }
    | { type: 'KEY_UP'; data: InputKeyUpData }
    | { type: 'CONTEXT_MENU'; data: InputContextMenuData }
    | { type: 'SCROLL'; data: InputScrollData }
    | { type: 'RESIZE'; data: InputResizeData }
    | { type: 'CURSOR_STYLE'; data: InputCursorStyleData };

/**
 * [Input] Tick 直前に Host がすべての Worker へ配信する入力スナップショット。
 * mod開発者は ECS System の `events` 引数から `EcsEventType.INPUT_*` で取得できる。
 */
export type EvtInput = {
    type: 'EVT_INPUT';
    payload: { events: InputFrameEvent[] };
};

// ─── Media Events (Host → Guest) ────────────────────────────────────────────

/** @deprecated EVT_MEDIA_STATE を使用する。 */
export type EvtMediaTimeUpdate = {
    type: 'EVT_MEDIA_TIME_UPDATE';
    payload: { targetId: string; currentTime: number; duration: number; loadId?: string };
};

/** @deprecated EVT_MEDIA_STATE の status/timeline.phase を使用する。 */
export type EvtMediaEnded = { type: 'EVT_MEDIA_ENDED'; payload: { targetId: string; loadId?: string } };

/** @deprecated EVT_MEDIA_STATE の error を使用する。 */
export type EvtMediaError = {
    type: 'EVT_MEDIA_ERROR';
    payload: { targetId: string; message: string; loadId?: string; error?: MediaError };
};

/** @deprecated EVT_MEDIA_STATE の status/duration/seekable を使用する。 */
export type EvtMediaLoaded = {
    type: 'EVT_MEDIA_LOADED';
    payload: { targetId: string; duration: number; loadId?: string; metadata?: MediaMetadata };
};

/** Host media state machine の正規 snapshot。 */
export type EvtMediaState = { type: 'EVT_MEDIA_STATE'; payload: MediaState };

/** 描く面の状態が変わった（大きさ・止める合図・画面上の位置）。 */
export type EvtSurfaceState = { type: 'EVT_SURFACE_STATE'; payload: SurfaceState };

/** Host → Guest イベントのユニオン型 */
export type ModHostEvent =
    | EvtLifecycleInit
    | EvtLifecycleTick
    | EvtPlayerJoined
    | EvtPlayerLeft
    | EvtPlayerCursorMoved
    | EvtSceneEntityUpdated
    | EvtRpcResponse
    | EvtCustom
    | EvtEntityWatch
    | EvtNetworkBroadcast
    | EvtInput
    | EvtUiAction
    | EvtMediaTimeUpdate
    | EvtMediaEnded
    | EvtMediaError
    | EvtMediaLoaded
    | EvtMediaState
    | EvtSurfaceState;

/** 後方互換エイリアス */
export type ModEvent = ModHostEvent;

// ============================================
// §3. コールバック型 (Ubi.Events へのリスナー引数)
//
// VRChat Udon の各 Player Event のシグネチャに相当。
// ============================================

/** onTick のコールバック。deltaTime は前フレームからの経過時間(ms) */
export type TickCallback = (deltaTime: number) => void;

/** onPlayerJoined のコールバック */
export type UserJoinedCallback = (user: User) => void;

/** onPlayerLeft のコールバック。userId のみ渡される */
export type UserLeftCallback = (userId: string) => void;

/** onPlayerCursorMoved のコールバック */
export type CursorMovedCallback = (userId: string, position: CursorPosition) => void;

/** onEntityUpdated のコールバック。更新後のエンティティスナップショットが渡される */
export type EntityUpdatedCallback = (entity: ComponentInstance) => void;

/** onCustomEvent のコールバック */
export type CustomEventCallback = (eventType: string, data: unknown) => void;

// ============================================
// §4. RPC戻り値型
//
// 各コマンドが resolve する値の型をまとめる。
// Host 側の実装で参照する。
// ============================================

/** SCENE_GET_ENTITY の戻り値 */
export type RpcGetEntityResult = ComponentInstance | null;

/** SCENE_CREATE_ENTITY の戻り値 */
export type RpcCreateEntityResult = string; // 作成されたエンティティのID

/** SCENE_UPDATE_ENTITY / SCENE_DESTROY_ENTITY の戻り値 */
/** SCENE_UPDATE_ENTITY / SCENE_DESTROY_ENTITY は void を返します */

/** NETWORK_FETCH の戻り値（FetchResult のエイリアス） */
export type RpcNetworkFetchResult = FetchResult;

/** ASSET_LOAD の戻り値（integrity 照合済みのバイト列） */
export type RpcAssetLoadResult = ArrayBuffer;

/** IDENTITY_TOKEN の戻り値。expiresAt はミリ秒の epoch。 */
export type RpcIdentityTokenResult = { token: string; expiresAt: number };

/**
 * SURFACE_OPEN の戻り値。`canvas` は `OffscreenCanvas`（Host から Worker へ移る）。
 * shared は DOM の型を持たないので、型は使う側（SDK・Host）が決める。
 */
export type RpcSurfaceOpenResult<TCanvas = unknown> = { canvas: TCanvas; state: SurfaceState };

/** FEED_READ の戻り値。並びはフィードが決め（instances.lively は人数の多い順）、件数は limit まで。 */
export type RpcFeedReadResult<N extends ModFeedName = ModFeedName> = ModFeedItem<N>[];
