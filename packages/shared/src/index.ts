// ゼロ依存の素朴な型（User/ComponentInstance/EntityTransform 等）は mod/entities.ts に分離。
// barrel（このファイル）を経由せず SDK 側から直接 import できるようにするため
// （dts-bundle-generator が schemas/* の zod スキーマまで読み込まずに済む、詳細は同ファイル参照）。
export * from './mod/entities';

import type {
    ComponentInstance,
    CursorPosition,
    EntityEphemeralPayload,
    EntityPatchPayload,
    User,
    UserStatus,
} from './mod/entities';
import type { WorldSnapshotPayload } from './world/instanceDefinition';

// ============================================
// 部屋の共有状態
// ============================================

/**
 * 部屋の共有状態の 1 件。インスタンスサーバーは値を解釈せず、revision による比較と交換と、
 * 書き込みの時刻（updatedAt・サーバー時刻の ms）・書いた参加者（updatedBy）だけを付ける。
 * キーの名前空間と値の意味は Host が決める（例: メディアのタイムラインは `media:<session>`）。
 */
export interface SharedStateEntry {
    key: string;
    value: unknown;
    revision: number;
    updatedAt: number;
    updatedBy: string;
}

/** `state:get` / `state:update` の応答。競合（code: 'conflict'）では今の entry を返す。 */
export type SharedStateResult =
    | { success: true; entry: SharedStateEntry | null; serverTime: number }
    | { success: false; error: string; code?: 'conflict'; entry?: SharedStateEntry | null; serverTime?: number };

export interface SharedStateUpdate {
    key: string;
    value: unknown;
    /** 今の revision（無いキーは 0）。一致しなければ書かずに競合を返す。 */
    expectedRevision: number;
}

// ============================================
// Instance WebSocket Event Types
// ============================================

/** 他の参加者のカーソル 1 件（cursor:moved・cursors:moved の要素） */
export interface CursorMovedPayload {
    userId: string;
    position: CursorPosition;
    heldEntityId?: string | null;
}

/**
 * world:join で宣言する、クライアントが受け取れる形。Go のインスタンスとフロントは別々にデプロイされるので、
 * 配り方を変えるときは宣言したクライアントにだけ新しい形で送る（docs/PROTOCOLS.md の D）。
 * - `cursors:batch`: カーソルを cursor:moved の代わりに cursors:moved でまとめて受ける
 */
export type InstanceFeature = 'cursors:batch';

/**
 * サーバーからクライアントへ送信されるイベント
 */
export interface ServerToClientEvents {
    /** ユーザー一覧の更新 */
    'users:update': (users: User[]) => void;

    /** ユーザーが参加 */
    'user:joined': (user: User) => void;

    /** ユーザーが退出 */
    'user:left': (userId: string) => void;

    /** ユーザーのカーソル位置更新 */
    'cursor:moved': (data: CursorMovedPayload) => void;

    /**
     * まとめたカーソル（features に `cursors:batch` を宣言した接続だけが受ける）。利用者ごとに最新の 1 件で、自分の分は含まない。
     * InstanceSocket が個々の cursor:moved に展開して配るので、このイベント自体は購読側に届かない。
     */
    'cursors:moved': (data: CursorMovedPayload[]) => void;

    /** ユーザーのステータス更新 */
    'status:changed': (data: { userId: string; status: UserStatus }) => void;

    /** エラー通知 */
    error: (message: string) => void;

    /** 同じアカウントが別のタブ・端末で参加したので、この接続は切られる（1 アカウント 1 接続） */
    'session:replaced': () => void;

    // ============================================
    // UEP Events (Server -> Client)
    // ============================================

    /** ワールド状態のスナップショット（拡張版） */
    'world:snapshot': (payload: WorldSnapshotPayload) => void;

    /** エンティティが作成された (flat ComponentInstance 単位) */
    'entity:created': (entity: ComponentInstance) => void;

    /** エンティティが更新された（Reliable） */
    'entity:patched': (payload: EntityPatchPayload) => void;

    /** エンティティのリアルタイムデータ（Volatile） */
    'entity:ephemeral': (payload: EntityEphemeralPayload) => void;

    /** エンティティが削除された */
    'entity:deleted': (entityId: string) => void;

    /** 見えない Entity（GameObject）の一覧が変わった（core:switch）。一覧そのものが届く */
    'entity:visibility': (payload: { hiddenEntities: string[] }) => void;

    // ============================================
    // Instance Events (Server -> Client)
    // ============================================

    /** インスタンス終了通知 */
    'instance:closing': (reason: string) => void;

    /** 共有状態が他の参加者に更新された（書いた本人へは応答で返すので送らない） */
    'state:changed': (entry: SharedStateEntry) => void;

    /** その場だけの知らせ（切断の予告など）。知らない種類も届くので parseServerNotice で読む */
    'server:notice': (notice: unknown) => void;
}

/**
 * クライアントからサーバーへ送信されるイベント
 */
export interface ClientToServerEvents {
    /** ワールドに参加 */
    'world:join': (
        data: {
            instanceId: string;
            user: Omit<User, 'id'>;
            /** 受け取れる形の宣言。InstanceSocket が付けるので呼び出し側は指定しない。 */
            features?: InstanceFeature[];
        },
        callback: (response: {
            success: boolean;
            userId?: string;
            instanceId?: string;
            error?: string;
            /** チケット再取得で復旧できる入室失敗。 */
            code?: 'ticket_invalid' | 'instance_unavailable';
        }) => void,
    ) => void;

    /** ワールドから退出 */
    'world:leave': (callback?: (response: { success: boolean }) => void) => void;

    /** カーソル位置を更新 */
    'cursor:move': (data: { position: CursorPosition; heldEntityId?: string | null }) => void;

    /** ステータスを更新 */
    'status:update': (status: UserStatus) => void;

    // ============================================
    // UEP Events (Client -> Server)
    // ============================================

    /** エンティティを作成 (flat ComponentInstance 単位) */
    'entity:create': (
        payload: Omit<ComponentInstance, 'id'>,
        callback: (response: { success: boolean; entity?: ComponentInstance; error?: string }) => void,
    ) => void;

    /** エンティティを更新（Reliable） */
    'entity:patch': (payload: EntityPatchPayload) => void;

    /** core:switch を押す（切り替えはインスタンスが行い、entity:visibility で全員に届く） */
    'switch:press': (
        payload: { componentId: string },
        callback: (response: { success: boolean; error?: string }) => void,
    ) => void;

    /**
     * 選んだ所に、部屋へのポータルを置く（どのワールドでも。1 人 1 つで、置き直すと前のものは消える）。インスタンスが
     * core:portal の Entity を作って entity:created で全員に配り、ROOM_PORTAL.LIFETIME_MS で消す（entity:deleted）。
     * z はインスタンスが部屋のいちばん前にする（画面に固定する Entity を除いた z のいちばん大きいものの 1 つ上。0 以上）。
     * x・y はポータルの真ん中（roomPortalCenter）、room は部屋のサーバーから見た行き先の住所。grant は backend の出した
     * 置く許可（ROOM_PORTAL_GRANT。backend のいる運用では必須、単体モードでは要らない）。
     */
    'portal:open': (
        payload: { room: string; x: number; y: number; grant?: string },
        callback: (response: { success: boolean; error?: string }) => void,
    ) => void;

    /** 自分の置いたポータルを閉じる */
    'portal:close': (callback: (response: { success: boolean; error?: string }) => void) => void;

    /** エンティティのリアルタイムデータ送信（Volatile） */
    'entity:ephemeral': (payload: EntityEphemeralPayload) => void;

    /** エンティティを削除 */
    'entity:delete': (entityId: string) => void;

    // ============================================
    // 部屋の共有状態 (Client -> Server)
    // ============================================

    /** 共有状態の今の値を取得する（入室・再接続の直後に使う） */
    'state:get': (data: { key: string }, callback: (result: SharedStateResult) => void) => void;

    /** expectedRevision が一致したときだけ共有状態を書き換える */
    'state:update': (data: SharedStateUpdate, callback: (result: SharedStateResult) => void) => void;
}

// ============================================
// Constants
// ============================================

/**
 * 環境変数キー定数
 * 各パッケージで散らばらないよう、ここで一元管理する
 */
export const ENV_KEYS = {
    /** バックエンドのポート番号 */
    PORT: 'PORT',

    /** ワールド定義ディレクトリのパス（ローカルファイル用、レガシー） */
    WORLDS_DIR: 'WORLDS_DIR',

    /** ワールドレジストリ認証トークン（プライベートリポジトリ向け） */
    WORLDS_REGISTRY_TOKEN: 'WORLDS_REGISTRY_TOKEN',

    /** 本体の外部到達 base URL。ローカル/ユーザー作成ワールドの正規 URL 生成に使う */
    PUBLIC_BASE_URL: 'PUBLIC_BASE_URL',

    /**
     * 配備の環境（backend の NODE_ENV と同じ値。chart が BFF に渡す）。BFF は Express のために NODE_ENV を常に production にするので、
     * 検索に載せてよいかはこちらで決める
     */
    DEPLOYMENT_ENVIRONMENT: 'DEPLOYMENT_ENVIRONMENT',

    /** バックエンドAPI URL（フロントエンド用、Next.js の NEXT_PUBLIC_ プレフィックス） */
    API_URL: 'NEXT_PUBLIC_API_URL',
} as const;

/**
 * サーバー設定（デフォルト値）
 */
export const SERVER_CONFIG = {
    /** バックエンドのポート番号 */
    PORT: 3001,

    /** 開発環境でのバックエンドURL */
    DEV_URL: 'http://localhost:3001',

    /** ワールド定義ディレクトリのデフォルト相対パス（バックエンドcwd基準） */
    WORLDS_DIR_DEFAULT: '../../worlds',
} as const;

// ============================================
// Re-export Schemas and Mods
// ============================================

export * from './account/botProtection';
export * from './account/displayNameChange';
export * from './account/favoritesVisibility';
export * from './account/fediverseSignIn';
export * from './account/handle';
export * from './account/home';
export * from './account/limits';
export * from './account/profile';
export * from './account/profileLanguages';
export * from './account/profileLinks';
export * from './account/richText';
export * from './account/roles';
export * from './account/signInIdentifier';
export * from './account/storage';
export * from './account/twoFactor';
export * from './federation';
export * from './feed/feedProblems';
export * from './feed/feeds';
export type { components as InstanceAPI } from './generated/instance';
export * from './mod/capability';
export * from './mod/componentRefs';
export * from './mod/errors';
export * from './mod/favorites';
export * from './mod/modLock';
export * from './mod/modSignature';
export * from './mod/packageRef';
export * from './mod/permission';
export * from './mod/prefab';
export * from './mod/previewImages';
export * from './mod/protocol';
export * from './mod/sandboxPolicy';
export * from './mod/serviceToken';
export * from './mod/surface';
export * from './mod/types';
export * from './mod/updatePolicy';
export * from './mod/versions';
export * from './mod/vnode';
export * from './notification/activity';
export * from './notification/serverNotice';
export * from './publishing/authorKeyDirectory';
export * from './publishing/cliAuth';
export * from './publishing/externalWorks';
export * from './publishing/signingKeys';
export * from './schemas';
export { createModLock, lockedMods } from './schemas/modLock.schema';
export * from './schemas/url.schema';
export { withoutWorldLock } from './schemas/world.schema';
export * from './schemas/worldVisibility.schema';
export * from './server/branding';
export * from './server/indexing';
export * from './server/serverInfo';
export * from './server/themeColor';
export {
    confirmEnvelopeAuthor,
    type EnvelopeInvalidReason,
    type EnvelopeVerdict,
    type SignatureFields,
    type SignatureTarget,
    SignedAuthorSchema,
    signaturePayload,
    signEnvelope,
    verifyEnvelope,
} from './signature/envelope';
export * from './social/blocks';
export * from './social/fediverse';
export * from './social/friends';
export * from './social/instanceAccess';
export * from './social/messageReactions';
export * from './social/messages';
export * from './social/presence';
export * from './social/userSearch';
export * from './world/assetRefs';
export * from './world/assets';
export * from './world/coreComponentProblems';
export * from './world/devEvents';
export * from './world/fetchUrl';
export * from './world/identity';
export * from './world/instanceDefinition';
export * from './world/pagePath';
export * from './world/publishRequirements';
export * from './world/remix';
export * from './world/requirements';
export * from './world/resolve';
export * from './world/roomPortal';
export * from './world/visibility';
export * from './world/worldVisibility';
