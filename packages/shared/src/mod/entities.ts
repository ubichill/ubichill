/**
 * ゼロ依存の素朴な型（zod不使用）。@ubichill/shared の index.ts（schemas/* の zod スキーマ群を
 * `export * from './schemas'` で抱える barrel）から意図的に分離している。
 *
 * mod/types.ts・mod/vnode.ts・mod/protocol.ts・mod/errors.ts はここに定義された型を参照するだけで
 * barrel（index.ts）を経由しない。これにより @ubichill/sdk の型定義バンドル（dts-bundle-generator）
 * が barrel 経由で schemas/* の zod スキーマ（型チェックが極めて重い）まで読み込まずに済み、
 * ビルド時間が約80倍短縮される（実測: 21秒 → 250ms）。index.ts はここから `export *` して
 * 既存の barrel 経由の消費者との後方互換を保つ。
 */

// ============================================
// User Types
// ============================================

/**
 * ユーザーのステータス
 * 'online' - オンライン
 * 'busy' - 作業中（カーソル固定）
 * 'dnd' - 話しかけないで（Do Not Disturb）
 * 'away' - 離席中
 * 'offline' - オフライン
 */
export type UserStatus = 'online' | 'busy' | 'dnd' | 'away' | 'offline';

/**
 * カーソル位置
 */
export interface CursorPosition {
    x: number;
    y: number;
}

/**
 * ユーザー情報
 *
 * 画像系フィールドは「プロフィール画像」と「カーソル画像」を別ものとして扱う:
 *  - `avatarUrl`: ネームプレート / プロフィールページ / 設定画面に出る顔写真
 *  - `cursorUrl`: マウス先端に重ねる小型アイコン (ユーザーごとに自由設定)
 * どちらも null 可。未設定時は本体側がデフォルト SVG で代替する。
 */
export interface User {
    id: string;
    name: string;
    /** プロフィール画像 URL (ネームプレートやユーザーページに表示) */
    avatarUrl?: string;
    /** カーソル先端に重ねる画像 URL (avatarUrl とは別物・別に設定できる) */
    cursorUrl?: string | null;
    status: UserStatus;
    position: CursorPosition;
    lastActiveAt: number;
}

// ============================================
// UEP (Ubichill Entity Protocol) Types
// ============================================

/**
 * エンティティの変形情報（位置・サイズ・回転）
 */
export interface EntityTransform {
    x: number;
    y: number;
    z: number; // レイヤー順
    w: number; // 幅
    h: number; // 高さ
    scale: number; // 拡大縮小
    rotation: number; // 回転角度（度）
}

/**
 * Component を1つも持たない GameObject（座標だけのマーカー/スポーン地点/矩形など）に対して
 * `flattenGameObject` が発行する予約済み ComponentInstance.type。
 *
 * Worker を持たないため、実際に mod を解決しようとしてはいけない
 * (Host 側は `loadMod` をスキップする)。`Ubi.entity.query`/`get` からは
 * 通常の ComponentInstance と同じように transform/entityId が見える。
 */
export const EMPTY_ENTITY_TYPE = '__entity__';

/**
 * 画面固定オーバーレイ（`overlay`）の基準となる画面の角。
 * transform.x/y はこの角からの距離（常に正の値）として解釈される。
 * 例: `'bottom-left'` + `{ x: 24, y: 24 }` は画面左下から 24px の位置。
 * 画面サイズに依存しないので、縦/横/タブレットいずれでも画面内に収まる。
 */
export const OVERLAY_ANCHORS = ['top-left', 'top-right', 'bottom-left', 'bottom-right'] as const;
export type OverlayAnchor = (typeof OVERLAY_ANCHORS)[number];

/**
 * 画面全体を覆う HUD レイヤーにする指定。transform の x/y/w/h は無視され（z のみ有効）、
 * mod が自前の絶対配置で画面の好きな場所に置ける。
 * 「左下にスティック・右下にボタン」のように1 Component で複数箇所へ配置したいときに使う。
 */
export const OVERLAY_FILL = 'fill';

/**
 * ワールドの後ろ（奥の層）で画面全体を覆う指定。背景を描く mod に使う。transform の x/y/w/h は無視され（z のみ有効）、
 * ポインタは受けない（ワールドが上にある）。カーソルに反応するときは Host の入力を読む。
 */
export const OVERLAY_BACKDROP = 'backdrop';

/** `overlay` に指定できる文字列（角 4 種 + 画面全体 + 奥の層）。 */
export const OVERLAY_MODES = [...OVERLAY_ANCHORS, OVERLAY_FILL, OVERLAY_BACKDROP] as const;

/**
 * Component の種類（manifest の `category`）。エディタの一覧の分け方と、ヒエラルキーでその Entity が何かを見せるのに使い、
 * 動きは変えない。`visual` は描くもの（見た目）、`script` は押す・動かすもの（スクリプト）、`data` は描かずに
 * ほかの部品や mod が読むもの（データ）。
 */
export const COMPONENT_CATEGORIES = ['visual', 'script', 'data'] as const;

export type ComponentCategory = (typeof COMPONENT_CATEGORIES)[number];

export const isComponentCategory = (value: unknown): value is ComponentCategory =>
    typeof value === 'string' && (COMPONENT_CATEGORIES as readonly string[]).includes(value);

/** `overlay` に指定できる値。`true` は `'top-left'` と同義。 */
export type OverlayMode = boolean | (typeof OVERLAY_MODES)[number];

/**
 * `overlay` 値を描画モードへ正規化する。
 *  - `'fill'`            … 画面全体を覆う HUD レイヤー
 *  - `'backdrop'`        … ワールドの後ろで画面全体を覆う奥の層
 *  - `OverlayAnchor`     … その角を基準に transform.x/y を距離として配置
 *  - `null`              … 画面固定しない（通常のワールド座標）
 */
export function resolveOverlayMode(
    overlay: OverlayMode | undefined,
): OverlayAnchor | typeof OVERLAY_FILL | typeof OVERLAY_BACKDROP | null {
    if (!overlay) return null;
    return overlay === true ? 'top-left' : overlay;
}

/** `core:*` は本体同梱のdata-only Component用予約namespace。 */
export function isCoreComponentNamespace(type: string): boolean {
    return type.startsWith('core:');
}

/**
 * Worker 互換の flat エンティティ。
 *
 * 1 GameObject 上の 1 Component に 1:1 で対応する。GameObject の hierarchy は
 * `entityId` (自身が乗る GameObject) と `parentEntityId` (親 GameObject) で表現。
 *
 * @template T ウィジェット固有のデータ型
 */
export interface ComponentInstance<T = unknown> {
    id: string;
    type: string;
    /** 自身が乗る GameObject の id。 */
    entityId?: string;
    /** 親 GameObject の id (子孫判定用)。ルートなら undefined。 */
    parentEntityId?: string;
    ownerId: string | null;
    lockedBy: string | null;
    /**
     * 画面固定オーバーレイ（HUD）として描画するか。角を指定すると transform.x/y をワールド座標では
     * なく「その角からの距離」として解釈し、ワールドスクロールの影響を受けなくなる。
     * `'fill'` は画面全体を覆うレイヤー。`true` は `'top-left'` と同義。
     */
    overlay?: OverlayMode;
    /**
     * スクロールしたときの動く速さ（見た目だけ。当たり判定は transform のまま）。1 がワールドと同じ（省略時）、
     * 0 は画面に固定、1 より大きいと手前で速く流れる。overlay の Entity には効かない。
     */
    parallax?: number;
    transform: EntityTransform;
    data: T;
}

/**
 * Entity (GameObject) に載る 1 つの Component。
 */
export interface EntityComponent<T = unknown> {
    type: string; // "modId:componentName"
    data: T;
}

/**
 * GameObject — `id` + `transform` を持つ「箱」。
 *
 * 振る舞いはすべて `components: EntityComponent[]` 経由で配布される。
 * Stage 1 ではエディタ / YAML / DB の表現のみで、runtime は flatten 後の ComponentInstance を使う。
 */
export interface WorldEntity {
    id: string;
    transform: EntityTransform;
    components: EntityComponent[];
    ownerId: string | null;
    lockedBy: string | null;
}

/**
 * エンティティパッチ（Reliable）のペイロード。
 * Stage 1 では flat ComponentInstance 単位の patch（旧形式維持）。
 */
export interface EntityPatchPayload {
    entityId: string;
    patch: Partial<Omit<ComponentInstance, 'id' | 'type'>>;
}

/**
 * エンティティエフェメラル（Volatile）のペイロード
 */
export interface EntityEphemeralPayload {
    entityId: string;
    data: unknown; // バックエンドはこの中身を解釈しない
}

// ============================================
// World Snapshot (拡張版)
// ============================================

/**
 * 利用可能な Component（ツールバー用）。
 * 1 component = 1 振る舞い。`id` は `modId:componentName` 形式。
 */
export interface AvailableComponent {
    id: string; // "modId:componentName"
    displayName: string;
    icon?: string;
    defaults?: Record<string, unknown>;
}

/**
 * ワールド環境設定
 */
export interface WorldEnvironmentData {
    backgroundColor: string;
    /**
     * mod が `Ubi.ride.exclusive()` を宣言した Entity に乗っている間だけ、その
     * ユーザーのアバターがキーボード移動 + カメラ追従になる(`packages/react` の
     * `RideContext`/`ridingSyncRef` 参照)。乗っていない間は worldSize は
     * スクロールコンテナの初期サイズのヒントに過ぎず、強制力は無い。
     */
    worldSize: { width: number; height: number };
    /** 背景の画像（http(s) の URL）。無ければ色だけ */
    backgroundImage?: string;
    /** cover はワールドの広さいっぱいに広げ、tile は元の大きさで並べる */
    backgroundImageFit?: 'cover' | 'tile';
    /** 背景の動画（http(s) の URL。音なし・くり返し）。画像より手前に描く */
    backgroundVideo?: string;
    /** 背景の動画の最後から最初へ戻るとき、最後のコマを何秒かけて消すか（つなぎ目をなめらかにする）。省略・0 はそのまま戻る */
    backgroundVideoFade?: number;
    /**
     * 背景（画像・動画）がスクロールで動く速さ。1 はワールドといっしょに動き（省略時。足す前の見た目）、0 は画面に固定。
     */
    backgroundParallax?: number;
}

/**
 * デフォルト設定
 */
export const DEFAULTS = {
    /** ユーザーのデフォルトステータス */
    USER_STATUS: 'online' as UserStatus,

    /** カーソル位置の初期値 */
    INITIAL_POSITION: { x: 0, y: 0 } as CursorPosition,

    /** デフォルトのワールド環境 */
    WORLD_ENVIRONMENT: {
        backgroundColor: '#F0F8FF',
        worldSize: { width: 2000, height: 1500 },
    } as WorldEnvironmentData,
} as const;
