import { z } from 'zod';
import { ROOM_PORTAL } from '../world/roomPortal';
import { RemixSourceSchema, WorldModSchema, WorldRequirementsSchema, WorldSourceSchema } from './world.schema';
import { WorldIdentitySchema } from './worldIdentity.schema';
import { WorldVisibilitySchema } from './worldVisibility.schema';

// ============================================
// Access Type（アクセス種別）
// ============================================

export const AccessType = z.enum(['public', 'friend_plus', 'friend_only', 'invite_only']);
export type AccessType = z.infer<typeof AccessType>;

// ============================================
// Instance Status（インスタンス状態）
// ============================================

export const InstanceStatus = z.enum(['active', 'full', 'closing']);
export type InstanceStatus = z.infer<typeof InstanceStatus>;

// ============================================
// Instance Access（アクセス設定）
// ============================================

export const InstanceAccessSchema = z.object({
    type: AccessType.default('public'),
    tags: z.array(z.string().max(20)).max(10).default([]),
});

export type InstanceAccess = z.infer<typeof InstanceAccessSchema>;

// ============================================
// Instance Stats（統計情報）
// ============================================

export const InstanceStatsSchema = z.object({
    currentUsers: z.number().int().nonnegative(),
    maxUsers: z.number().int().positive(),
});

export type InstanceStats = z.infer<typeof InstanceStatsSchema>;

// ============================================
// Instance Connection（接続情報）
// ============================================

export const InstanceConnectionSchema = z.object({
    url: z.string(),
    namespace: z.string(),
});

export type InstanceConnection = z.infer<typeof InstanceConnectionSchema>;

// ============================================
// Instance（インスタンス）
// ============================================

export const InstanceSchema = z.object({
    /** このサーバーの部屋は ID、ほかのサーバーの部屋は住所（`<部屋の ID>@<ドメイン>`） */
    id: z.string(),
    status: InstanceStatus,
    leaderId: z.string(),
    createdAt: z.string().datetime(),
    expiresAt: z.string().datetime().nullable(),

    world: z.object({
        id: z.string(),
        version: z.string(),
        displayName: z.string(),
        description: z.string().optional(),
        thumbnail: z.string().optional(),
        authorId: z.string(),
        /** ワールド作成者の表示名（YAML metadata.author.name または DB users.name） */
        authorName: z.string().optional(),
        /** どのサーバー/由来のワールドか（provenance）。一覧・詳細で origin を明示する。 */
        source: WorldSourceSchema.optional(),
        /** 使用 mod（リモートワールドでも instance に載せて詳細で表示できるようにする）。 */
        mods: z.array(WorldModSchema).default([]),
        /** 作者署名の検証結果。未署名なら入室前に確認する。 */
        identity: WorldIdentitySchema.optional(),
        /** ワールドを保存した ubichill の版。入る前に、この Host で一部が動かない可能性を知らせる。 */
        requires: WorldRequirementsSchema.optional(),
        /** ワールドの公開範囲（付き方は ResolvedWorld と同じ。プライベートなら部屋へのポータルは部屋を作った人だけが置ける） */
        visibility: WorldVisibilitySchema.optional(),
    }),

    access: InstanceAccessSchema,
    stats: InstanceStatsSchema,
    connection: InstanceConnectionSchema,
    /** 見ている人がそのまま入れるか。招待のみの部屋がフレンドに見えているだけなら false（入るには招待が要る） */
    canJoin: z.boolean().optional(),
    /**
     * ほかのサーバーの部屋（連合）。部屋のことはそのサーバーが決め、ワールドの確認は見る人のサーバーが行う。
     * leaderId は作成者の actor の URL。connection は使わない（入るときに部屋のサーバーの WebSocket を受け取る）
     */
    remote: z.object({ domain: z.string(), url: z.string() }).optional(),
});

export type Instance = z.infer<typeof InstanceSchema>;

// ============================================
// API Request/Response Types
// ============================================

/**
 * インスタンス作成リクエスト
 */
export const CreateInstanceRequestSchema = z.object({
    worldId: z.string(),
    access: z
        .object({
            type: AccessType.optional(),
            tags: z.array(z.string().max(20)).max(10).optional(),
        })
        .optional(),
    settings: z
        .object({
            maxUsers: z.number().int().positive().optional(),
        })
        .optional(),
    /**
     * 作ってからこの間（ms）は、空でも消さない。ポータルの先に作る部屋は、置いた人が入らずに残るので、
     * ポータルが消えるまで待つ（長くはできない。誰も来ない部屋を残し続けない）。
     */
    holdEmptyMs: z.number().int().min(1).max(ROOM_PORTAL.LIFETIME_MS).optional(),
});

export type CreateInstanceRequest = z.infer<typeof CreateInstanceRequestSchema>;

/**
 * インスタンス一覧取得クエリ
 */
export const ListInstancesQuerySchema = z.object({
    tag: z.string().optional(),
    worldId: z.string().optional(),
});

export type ListInstancesQuery = z.infer<typeof ListInstancesQuerySchema>;

/**
 * ワールド一覧レスポンス（簡易版）
 */
export const WorldListItemSchema = z.object({
    /** ワールドの一意キー＝正規 URL。 */
    url: z.string().url(),
    /** 由来メタデータ（provenance）。 */
    source: WorldSourceSchema,
    remixOf: RemixSourceSchema.optional(),
    id: z.string(),
    displayName: z.string(),
    description: z.string().optional(),
    thumbnail: z.string().optional(),
    version: z.string(),
    capacity: z.object({
        default: z.number(),
        max: z.number(),
    }),
    /** ワールド作成者のユーザーID（本体作成のみ） */
    authorId: z.string().optional(),
    /** ワールド作成者の表示名（YAML metadata.author.name 由来） */
    authorName: z.string().optional(),
    /** このワールドが使う mod 一覧。 */
    mods: z.array(WorldModSchema).default([]),
    /** 識別結果。連合ピアの一覧由来は自己申告で検証できないため付与しない。 */
    identity: WorldIdentitySchema.optional(),
    /** 公開範囲（付き方は ResolvedWorld と同じ。付かなければパブリック） */
    visibility: WorldVisibilitySchema.optional(),
    /**
     * このサーバーでの共有ページのパス（`/@handle/name`）。外部のワールドで、作者がここのアカウントだと署名で確かめられ、
     * 作者がユーザーページに登録しているときだけ付く（本体のワールドは正規 URL から作れるので付けない）。
     */
    sharePath: z
        .string()
        .regex(/^\/@[^/]+\/[^/]+$/)
        .optional(),
    createdAt: z.string().datetime().optional(),
    updatedAt: z.string().datetime().optional(),
});

export type WorldListItem = z.infer<typeof WorldListItemSchema>;
