import {
    assetKindOf,
    isAssetPath,
    isAssetRef,
    isCoreComponentNamespace,
    isCoreComponentType,
    readCoreComponentData,
} from '@ubichill/core-components';
import { z } from 'zod';
import { parseFederationUrl } from '../federation/urls';
import { OVERLAY_MODES } from '../mod/entities';
import { PackageAuthorSchema } from '../mod/packageRef';
import {
    ASSET_INTEGRITY_PATTERN,
    assetRefUses,
    v1alpha2FeaturesOf,
    WORLD_API_VERSION_V1ALPHA2,
    WORLD_API_VERSIONS,
} from '../world/assetRefs';
import { ModLockSchema } from './modLock.schema';
import { WorldIdentitySchema } from './worldIdentity.schema';
import { WorldVisibilitySchema } from './worldVisibility.schema';

// ============================================
// 定数
// ============================================

export const LIMITS = {
    MAX_YAML_SIZE: 100 * 1024, // 100KB
    /** ワールドを送る依頼（yaml・lock・署名を JSON にしたもの）の上限。yaml の上限に lock と署名の分を足した余裕。 */
    MAX_PUBLISH_REQUEST_SIZE: 512 * 1024,
    MAX_STRING_LENGTH: 1000,
    MAX_INITIAL_ENTITIES: 500,
    /** ワールドに含める素材の数 */
    MAX_WORLD_ASSETS: 500,
    MAX_COMPONENTS_PER_ENTITY: 32,
    MAX_DEPENDENCY_DEPTH: 3,
    MAX_TAGS: 10,
    /** Entity の表示名（エディタで見分けるための名前。参照には id を使う） */
    MAX_ENTITY_NAME_LENGTH: 50,
    MAX_WORLDS_PER_USER: 5,
    /** 1 つのワールドに残す公開の版の数（limitsFor から使う）。 */
    MAX_VERSIONS_PER_WORLD: 3,
    MAX_FAVORITES_PER_USER: 100,
    MAX_WORLD_URL_LENGTH: 2048,
} as const;

// ============================================
// 共通スキーマ
// ============================================

/**
 * 安全な文字列（スクリプト注入防止）
 */
export const SafeString = z
    .string()
    .max(LIMITS.MAX_STRING_LENGTH)
    .refine((s) => !/<script/i.test(s), 'Script tags not allowed');

/**
 * kebab-case ID
 */
export const KebabCaseId = z
    .string()
    .min(1)
    .max(50)
    .regex(/^[a-z0-9-]+$/, 'Must be kebab-case');

/**
 * SemVer バージョン
 */
export const SemVer = z.string().regex(/^\d+\.\d+\.\d+$/, 'Must be valid SemVer (x.y.z)');

/**
 * 色コード（HEX）
 */
export const HexColor = z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'Must be valid hex color');

/**
 * Transform（位置・サイズ・回転）
 */
export const TransformSchema = z.object({
    x: z.number(),
    y: z.number(),
    z: z.number().default(0),
    w: z.number().positive().optional(),
    h: z.number().positive().optional(),
    scale: z.number().positive().optional().default(1),
    rotation: z.number().default(0),
});

// ============================================
// Author 情報
// ============================================

export const AuthorSchema = z.object({
    name: SafeString,
    url: z.string().url().optional(),
});

// ============================================
// World Source（provenance / 由来）
// ワールドは URL で識別される。source はその URL が
// 「どこ由来か」を示すメタデータ（フェデレーション用）。
// ============================================

export const WorldSourceKind = {
    /** 本体（このインスタンス）がホストするワールド */
    Local: 'local',
    /** GitHub 上の YAML / ディレクトリ */
    GitHub: 'github',
    /** 設定されたレジストリ由来 */
    Registry: 'registry',
    /** 別の ubichill インスタンス由来 */
    RemoteInstance: 'remote-instance',
    /** 任意の外部 URL */
    Url: 'url',
} as const;

export const WorldSourceSchema = z.object({
    kind: z.enum([
        WorldSourceKind.Local,
        WorldSourceKind.GitHub,
        WorldSourceKind.Registry,
        WorldSourceKind.RemoteInstance,
        WorldSourceKind.Url,
    ]),
    /** ワールド YAML を取得できる正規 URL（＝ワールドの一意キー） */
    url: z.string().url(),
    /** 由来レジストリの表示名（例: "ubichill official"） */
    registryName: z.string().optional(),
    /** 由来 ubichill インスタンスの base URL（フェデレーション時） */
    originInstance: z.string().url().optional(),
});

export type WorldSource = z.infer<typeof WorldSourceSchema>;

/** 作者が記した直前のリミックス元。URL だけでも親をたどれる。権限の判定には使わない。 */
export const RemixSourceSchema = z.object({
    url: z
        .url({ protocol: /^https?$/ })
        .max(LIMITS.MAX_WORLD_URL_LENGTH)
        .refine((value) => {
            const url = parseFederationUrl(value, { allowHttp: true });
            return !!url && !url.search && !url.hash;
        }, 'リミックス元の URL に認証情報・クエリ・フラグメントは含められません'),
    displayName: SafeString,
    /** 任意。URL のオリジンの中で、名前を変えても同じ ID。 */
    worldId: KebabCaseId.optional(),
});
export type RemixSource = z.infer<typeof RemixSourceSchema>;

/**
 * ワールドの canonical URL（`.../api/v1/authors/:handle/worlds/:name.yaml`）から、
 * ユーザーに配る**共有 URL**（`.../@handle/name`）を作る。共有・コピーはこちらを使う。
 * 以前の内部 ID の形（`.../api/v1/worlds/:id`）は `.../world/:id` にする。
 * `viewerOrigin` がある場合、外部 URL は現在の Ubichill の `/world?url=...` で包む。
 * これにより配布元サーバーの登録・フォロー無しで、YAML URL を共有ページとして開ける。
 * `viewerOrigin` が無い従来呼び出しでは、ubichill ホストでない任意 URL（GitHub raw 等）は
 * そのまま返す。
 */
export function worldShareUrl(url: string, viewerOrigin?: string): string {
    if (viewerOrigin) {
        const origin = viewerOrigin.replace(/\/$/, '');
        return `${origin}/world?url=${encodeURIComponent(url)}`;
    }
    const author = /^(https?:\/\/[^/]+)\/api\/v1\/authors\/([^/?#]+)\/worlds\/([^/?#.]+)/.exec(url);
    if (author) return `${author[1]}/@${author[2]}/${author[3]}`;
    const m = /^(https?:\/\/[^/]+)\/(?:api\/v1\/worlds|world)\/([^/?#.]+)/.exec(url);
    return m ? `${m[1]}/world/${m[2]}` : url;
}

/**
 * ワールドの由来ドメインを返す。ローカル（このインスタンス）は null。
 * リモート/外部は host 部分（例 `example.com`）。
 * インスタンス詳細で「どのサーバー由来か」を名前の下に小さく出す用途。
 * 将来はサーバー設定のマーク＋名を出すが、今はドメインのみ。
 */
export function worldOriginDomain(source: WorldSource): string | null {
    if (source.kind === WorldSourceKind.Local) return null;
    // shared は DOM/Node 非依存なので URL は使わず素の文字列処理で host を取り出す。
    const base = source.originInstance ?? source.url;
    const host = base.replace(/^https?:\/\//i, '').replace(/[/?#].*$/, '');
    return host || null;
}

/** ワールドの由来（どのサーバー/レジストリか）を人間向けラベルにする。UI の origin バッジ用。 */
export function worldSourceLabel(source: WorldSource): string {
    switch (source.kind) {
        case WorldSourceKind.Local:
            return 'このインスタンス';
        case WorldSourceKind.GitHub:
            return source.registryName ? `GitHub: ${source.registryName}` : 'GitHub';
        case WorldSourceKind.RemoteInstance: {
            // shared は DOM/Node 非依存なので URL は使わず host 部分を素の文字列処理で取り出す。
            const host = source.originInstance?.replace(/^https?:\/\//i, '').replace(/[/?#].*$/, '');
            return host || '外部インスタンス';
        }
        case WorldSourceKind.Registry:
            return source.registryName ?? 'レジストリ';
        default:
            return '外部 URL';
    }
}

// ============================================
// World Environment（環境設定）
// ============================================

/** 背景の画像の敷き方。cover はワールドの広さいっぱいに広げ、tile は元の大きさで並べる。 */
export const BACKGROUND_IMAGE_FITS = ['cover', 'tile'] as const;

/** 背景の画像・動画。http(s) の URL か、ワールドに含めた素材（`asset:<パス>`。種類は定義全体で確かめる） */
const BackgroundImageUrl = z
    .string()
    .max(2048)
    .refine(
        (value) => z.url({ protocol: /^https?$/ }).safeParse(value).success || isAssetRef(value),
        'http(s) の URL か、ワールドに含めた素材（asset:<パス>）を入れてください',
    );

/** サムネイル。今までどおりの URL か、ワールドに含めた画像 */
const ThumbnailUrl = z
    .string()
    .refine(
        (value) => z.url().safeParse(value).success || isAssetRef(value),
        'URL か、ワールドに含めた画像（asset:<パス>）を入れてください',
    );

/** ワールドに含めた素材（パス → ハッシュ）。中身は YAML の隣の `<名前>.assets/<パス>` */
const WorldAssetsSchema = z
    .record(
        z
            .string()
            .refine(isAssetPath, '素材のパスは <名前>.assets/ の中の相対パス（含められる拡張子）で書いてください'),
        z.string().regex(ASSET_INTEGRITY_PATTERN, '素材のハッシュは sha256-<base64> で書いてください'),
    )
    .refine((assets) => Object.keys(assets).length <= LIMITS.MAX_WORLD_ASSETS, {
        message: `素材は ${LIMITS.MAX_WORLD_ASSETS} 個までです`,
    });

/** Entity の視差（`parallax`）に入れられる範囲。 */
export const PARALLAX_RANGE = { min: 0, max: 3 } as const;

/** 背景の動画のつなぎ目を消す秒数の上限（長いと最後のコマが止まって見える） */
export const BACKGROUND_VIDEO_FADE_MAX = 3;

export const WorldEnvironmentSchema = z.object({
    backgroundColor: HexColor.default('#F0F8FF'),
    // 既定値を持たせない（足す前のワールドの解釈を変えない）。無ければ背景は色だけ
    backgroundImage: BackgroundImageUrl.optional(),
    backgroundImageFit: z.enum(BACKGROUND_IMAGE_FITS).optional(),
    backgroundVideo: BackgroundImageUrl.optional(),
    backgroundVideoFade: z.number().min(0).max(BACKGROUND_VIDEO_FADE_MAX).optional(),
    /** 背景がスクロールで動く速さ。1（省略時）はワールドといっしょ、0 は画面に固定 */
    backgroundParallax: z.number().min(0).max(1).optional(),
    worldSize: z
        .object({
            width: z.number().positive().default(2000),
            height: z.number().positive().default(1500),
        })
        .default({ width: 2000, height: 1500 }),
});

// ============================================
// World Capacity（キャパシティ設定）
// ============================================

export const WorldCapacitySchema = z.object({
    default: z.number().int().positive().default(10),
    max: z.number().int().positive().default(20),
});

// ============================================
// Entity / Component（ECS スキーマ）
//
// 設計:
// - Entity (GameObject) は id + transform のみを持つ「箱」
// - Component (`<mod>:<name>`) が振る舞いを配布する
// - 1 Entity に複数の Component を載せられる
// ============================================

/**
 * Component 型識別子: `modId:componentName` 形式。
 * 例: `pen:tray`, `video-player:videoSurface`
 */
export const ComponentTypeSchema = z.string().regex(/^[a-z0-9-]+:[a-zA-Z0-9_-]+$/, 'Must be "modId:componentName"');

/**
 * Entity に載る 1 つの Component。
 *
 * `transform` は Entity 自体の transform に対する上書き。全フィールド
 * （x/y/z/w/h/rotation/scale）を上書きし、省略時は Entity の transform をそのまま継承する（後方互換）。
 * 同一 Entity に複数 Component を載せたとき、互いの占有領域が衝突しないようにするための機構。
 */
export const EntityComponentSchema = z
    .object({
        /**
         * Entity 内で永続する Component の識別子（省略時は配列 index 由来のフォールバック）。
         * 明示すると、Component の並べ替え・挿入・削除をしても他 Component の
         * flat id (`${entityId}::${id}`) が変わらない。新規に Component を追加する際は
         * World Editor が自動採番する。
         */
        id: KebabCaseId.optional(),
        type: ComponentTypeSchema,
        data: z.record(z.string(), z.unknown()).default({}),
        transform: TransformSchema.partial().optional(),
        /**
         * 画面固定オーバーレイ（HUD）として描画するか。角(`top-left` 等)を指定すると transform.x/y を
         * ワールド座標ではなく「その角からの距離」として解釈し、ワールドスクロールの影響を受けなくなる。
         * 画面サイズに依存しないので縦/横/タブレットいずれでも画面内に収まる
         * (例: `bottom-left` + `{x: 24, y: 24}` は常に画面左下)。
         * `fill` は画面全体を覆うレイヤーで、transform の x/y/w/h は無視され mod が自前で配置する。
         * `true` は `top-left` と同義。
         * mod の manifest (`config.overlay`) は Component 追加時の既定値としてのみ使い、
         * 追加後はここで Entity ごとに上書きできる。
         */
        overlay: z.union([z.boolean(), z.enum(OVERLAY_MODES)]).optional(),
        /** スクロールで動く速さ（見た目だけ）。1 がワールドと同じ・0 が画面に固定・1 より大きいと手前。{@link PARALLAX_RANGE} */
        parallax: z.number().min(PARALLAX_RANGE.min).max(PARALLAX_RANGE.max).optional(),
    })
    .superRefine((component, ctx) => {
        // この版が知らない本体の部品・項目は、断らずに残して使わない（新しい ubichill のワールドも開ける）。
        // 書く側（エディタ・CLI）は findCoreComponentProblems で知らせる
        if (!isCoreComponentType(component.type)) return;
        const result = readCoreComponentData(component.type, component.data);
        if (result.success) return;
        for (const issue of result.error.issues) {
            ctx.addIssue({ ...issue, path: ['data', ...issue.path] });
        }
    });

/**
 * Entity (GameObject) に付与する自由なタグ。
 * Unity の Tag 相当。フィルタ / クエリ / レイヤー用途で使う。
 * 安全のため kebab-case + 数字 + アンダースコア程度に限定。
 */
export const EntityTagSchema = z
    .string()
    .min(1)
    .max(40)
    .regex(/^[a-z0-9_-]+$/, 'tag は小文字英数 + - _ のみ');

/**
 * Initial Entity (GameObject)。
 * 1 Entity に複数 Component + 子 Entity を持つ Unity 風階層。
 * `transform` の x/y は親 Entity 基準の相対座標。
 */
export interface InitialEntity {
    id: string;
    /** 表示名（日本語も可）。エディタで見分けるためだけに使い、参照は id で行う。省略は id を出す */
    name?: string;
    transform: z.infer<typeof TransformSchema>;
    components: Array<z.infer<typeof EntityComponentSchema>>;
    tags: string[];
    children: InitialEntity[];
    /** false なら部屋に入った時点で見えない（子も）。`core:switch` で切り替える。省略は見える */
    visible?: boolean;
    prefab?: PrefabLink;
}

/** 展開したプレハブの出典。元データは配布先にあり、DB にスナップショットを複製しない。 */
export const PrefabLinkSchema = z.object({
    modId: KebabCaseId,
    name: KebabCaseId,
    version: SemVer,
    manifestIntegrity: z.string().regex(/^sha256-[A-Za-z0-9+/]{43}=$/),
    baseUrl: z.string().url().optional(),
    author: PackageAuthorSchema.optional(),
    entityIds: z.record(KebabCaseId, KebabCaseId),
});
export type PrefabLink = z.infer<typeof PrefabLinkSchema>;

export const InitialEntitySchema: z.ZodType<InitialEntity> = z.lazy(() =>
    z.object({
        id: KebabCaseId,
        name: z.string().min(1).max(LIMITS.MAX_ENTITY_NAME_LENGTH).optional(),
        transform: TransformSchema,
        components: z.array(EntityComponentSchema).max(LIMITS.MAX_COMPONENTS_PER_ENTITY).default([]),
        tags: z.array(EntityTagSchema).max(LIMITS.MAX_TAGS).default([]),
        children: z.array(InitialEntitySchema).max(LIMITS.MAX_INITIAL_ENTITIES).default([]),
        visible: z.boolean().optional(),
        prefab: PrefabLinkSchema.optional(),
    }),
);

/**
 * `initialEntities` ツリー全体で id が一意であることを検証する純関数。
 * 重複があれば最初の衝突 id を返す。
 *
 * runtime flatten 時に `entityId` および `${entityId}::${i}` 形式の
 * ComponentInstance.id を生成するため、id 衝突は state/patch の誤適用に直結する。
 */
function findDuplicateId(entities: InitialEntity[]): string | null {
    const seen = new Set<string>();
    const walk = (e: InitialEntity): string | null => {
        if (seen.has(e.id)) return e.id;
        seen.add(e.id);
        for (const child of e.children) {
            const dup = walk(child);
            if (dup) return dup;
        }
        return null;
    };
    for (const e of entities) {
        const dup = walk(e);
        if (dup) return dup;
    }
    return null;
}

/** `initialEntities` 配列に対するツリー全体 id ユニーク制約。 */
export const InitialEntitiesSchema = z
    .array(InitialEntitySchema)
    .max(LIMITS.MAX_INITIAL_ENTITIES)
    .default([])
    .superRefine((entities, ctx) => {
        const dup = findDuplicateId(entities);
        if (dup) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                message: `Entity id "${dup}" がツリー内で重複しています (子孫を含めて一意である必要があります)`,
            });
        }
    });

/**
 * initialEntities ツリー（子孫含む）を走査し、使用 mod の modId を重複なく集める純関数。
 * component 型 `modId:componentName` の modId 部分を拾う。
 * loader（lock 構築）と backend（collectMods）が共有する単一の走査ロジック。
 */
export function collectModIds(entities: InitialEntity[]): string[] {
    const ids = new Set<string>();
    const walk = (e: InitialEntity): void => {
        for (const c of e.components) {
            if (isCoreComponentNamespace(c.type)) continue;
            const modId = c.type.split(':')[0];
            if (modId) ids.add(modId);
        }
        for (const child of e.children ?? []) walk(child);
    };
    for (const e of entities) walk(e);
    return [...ids];
}

/**
 * ワールドが実行し得る mod（初期エンティティの mod と dependencies の和集合、core は除く）。
 * dependencies だけに書かれた mod も実行中に生成され得るため、lock はこの全部を固定する必要がある。
 */
export function requiredLockModIds(spec: {
    initialEntities: InitialEntity[];
    dependencies?: Array<{ name: string }>;
}): string[] {
    const fromDeps = (spec.dependencies ?? []).map((d) => d.name).filter((name) => !isCoreComponentNamespace(name));
    return [...new Set([...collectModIds(spec.initialEntities), ...fromDeps])];
}

/** lock に固定されていない mod（空なら全部固定済み）。 */
export function unlockedModIds(
    spec: { initialEntities: InitialEntity[]; dependencies?: Array<{ name: string }> },
    lock:
        | { lockVersion?: number; mods: Record<string, unknown>; packages?: Record<string, unknown> }
        | null
        | undefined,
): string[] {
    return requiredLockModIds(spec).filter((id) => !(lock?.lockVersion === 2 ? lock.packages : lock?.mods)?.[id]);
}

// ============================================
// World Permissions（権限設定）
// ============================================

export const WorldPermissionsSchema = z.object({
    allowGuestCreate: z.boolean().default(false),
    allowGuestDelete: z.boolean().default(false),
});

// ============================================
// World Dependencies（依存関係）
// ============================================

// `url` があれば外部 mod（GitHub Pages 等）をその URL から取得し、無ければローカル
// （public mods / MOD_BASE_URL）から解決する。`type` ディスクリミネータは廃止し、web の思想
// （すべて URL で識別）に合わせて `url` の有無で判定する。旧 `type: 'local' | 'url' | 'repository'`
// は余剰プロパティとして無視され、`url` の有無で同じ結果になるため後方互換は保たれる。
export const DependencySourceSchema = z.object({
    url: z.string().url().optional(),
    author: PackageAuthorSchema.optional(),
    // 完全一致 (x.y.z) の pin か、明示的な 'latest' のどちらか。省略時は 'latest'（既存ワールドとの後方互換）。
    // 'latest' は lock を作り直すときに最新版を取る意味で、保存・公開は既存の lock を保つ。版が動くのは
    // 明示的な `ubichill install <world.yaml>` と `ubichill update` のときだけ（update は作者参照の依存を正確な版に書き換える）。
    version: z.union([SemVer, z.literal('latest')]).default('latest'),
});
export type DependencySource = z.infer<typeof DependencySourceSchema>;

export const DependencySchema = z.object({
    name: z.string().refine((name) => name !== 'core', 'core はインストール不要の標準 Component です'),
    source: DependencySourceSchema,
});
export type Dependency = z.infer<typeof DependencySchema>;

// ============================================
// World Definition（ワールド定義 CRD）
// ============================================

/**
 * ワールドを保存した ubichill の版（Host ⇔ mod のプロトコルの版、`PROTOCOL_VERSION`）。エディタが保存のたびに書き、
 * 作者は書かなくてよい。これより古い Host（更新していないほかのサーバー）は、開く前に一部が動かない可能性を知らせる。
 * 互換を壊す変更が避けられなくなったときに、古いワールドを見分けて移し替える手がかりにもなる。無いワールドは 0 とみなす。
 */
export const WorldRequirementsSchema = z.object({
    protocol: z.number().int().min(0),
});
export type WorldRequirements = z.infer<typeof WorldRequirementsSchema>;

export const WorldDefinitionSchema = z
    .object({
        apiVersion: z.enum(WORLD_API_VERSIONS, {
            message: 'この ubichill が知らない形式の版です（新しい ubichill で作ったワールドかもしれません）',
        }),
        kind: z.literal('World'),
        metadata: z.object({
            name: KebabCaseId,
            version: SemVer,
            author: AuthorSchema.optional(),
            remixOf: RemixSourceSchema.optional(),
        }),
        spec: z.object({
            displayName: SafeString,
            description: SafeString.optional(),
            thumbnail: ThumbnailUrl.optional(),
            capacity: WorldCapacitySchema.default({ default: 10, max: 20 }),
            environment: WorldEnvironmentSchema.optional(),
            assets: WorldAssetsSchema.optional(),
            // 依存関係
            dependencies: z.array(DependencySchema).optional(),
            initialEntities: InitialEntitiesSchema,
            permissions: WorldPermissionsSchema.optional(),
            requires: WorldRequirementsSchema.optional(),
            // mod 完全性ロック（保存時に焼き込む）。外部 provenance のワールドでは
            // ロード時にこの hash と照合し、不一致 mod の実行を拒否する。
            lock: ModLockSchema.optional(),
        }),
    })
    .superRefine((def, ctx) => {
        const listed = def.spec.assets ?? {};
        for (const use of assetRefUses(def.spec)) {
            if (!Object.hasOwn(listed, use.path)) {
                ctx.addIssue({ code: 'custom', path: use.at, message: `素材 ${use.path} が spec.assets にありません` });
            } else if (assetKindOf(use.path) !== use.kind) {
                ctx.addIssue({
                    code: 'custom',
                    path: use.at,
                    message: use.kind === 'video' ? '動画（mp4・webm）を入れてください' : '画像を入れてください',
                });
            }
        }
        // 新しい機能を使うワールドは新しい版で書く（古いサーバーには、知らない版として断らせる）
        const features = v1alpha2FeaturesOf(def);
        if (features.length > 0 && def.apiVersion !== WORLD_API_VERSION_V1ALPHA2) {
            ctx.addIssue({
                code: 'custom',
                path: ['apiVersion'],
                message: `${features.join('・')}を使うワールドは apiVersion を ${WORLD_API_VERSION_V1ALPHA2} にしてください`,
            });
        }
    });

export type WorldDefinition = z.infer<typeof WorldDefinitionSchema>;
export type WorldEnvironment = z.infer<typeof WorldEnvironmentSchema>;
export type WorldCapacity = z.infer<typeof WorldCapacitySchema>;
export type EntityComponentDef = z.infer<typeof EntityComponentSchema>;
export type ComponentType = z.infer<typeof ComponentTypeSchema>;
export type EntityTag = z.infer<typeof EntityTagSchema>;

// ============================================
// World Create Input（ブラウザフォーム用）
// metadata.name はサーバー側で nanoid 生成、author はセッションから補完するため不要。
// ============================================

export const WorldCreateInputSchema = z.object({
    displayName: SafeString,
    description: SafeString.optional(),
    thumbnail: z.string().url().optional(),
    capacity: WorldCapacitySchema.default({ default: 10, max: 20 }),
    environment: WorldEnvironmentSchema.optional(),
    dependencies: z.array(DependencySchema).optional(),
    initialEntities: InitialEntitiesSchema,
    permissions: WorldPermissionsSchema.optional(),
});

export type WorldCreateInput = z.infer<typeof WorldCreateInputSchema>;

// ============================================
// World Mod（ワールドが使う mod）
// ============================================

export const WorldModSchema = z.object({
    /** mod id（component 型 `modId:name` の modId、または dependency 名）。 */
    id: z.string(),
    /** バージョン（dependency に宣言があれば。component 由来のみだと不明）。 */
    version: z.string().optional(),
});

export type WorldMod = z.infer<typeof WorldModSchema>;

// ============================================
// Resolved World（解決済みワールド）
// ============================================

export const ResolvedWorldSchema = z.object({
    /** ワールドの一意キー＝正規 URL（instances/favorites はこれで参照する）。 */
    url: z.string().url(),
    /** 由来メタデータ（provenance）。 */
    source: WorldSourceSchema,
    id: z.string(), // 人間が読める識別子（name）
    authorId: z.string().optional(), // 本体作成ワールドのユーザーID（外部ワールドは無い場合あり）
    authorName: z.string().optional(), // YAML metadata.author.name
    remixOf: RemixSourceSchema.optional(),
    version: z.string(),
    displayName: z.string(),
    description: z.string().optional(),
    thumbnail: z.string().optional(),
    environment: WorldEnvironmentSchema,
    capacity: WorldCapacitySchema,
    dependencies: z.array(DependencySchema).optional(),
    initialEntities: z.array(InitialEntitySchema),
    /** このワールドが使う mod 一覧（component 型と dependencies から算出。version は dependency 宣言由来）。 */
    mods: z.array(WorldModSchema).default([]),
    /** mod 完全性ロック（あれば）。ロード時の hash 照合・capability 天井に使う。 */
    lock: ModLockSchema.optional(),
    /** 識別結果（署名検証済み / 未署名）。解決側が付与する。 */
    identity: WorldIdentitySchema.optional(),
    requires: WorldRequirementsSchema.optional(),
    /**
     * ワールドの公開範囲（公開の有無を含めたもの）。このサーバーのワールドと、作者のサーバーがプライベートと知らせた
     * 外部のワールドに付く。ほかの外部・同梱のワールドは付かない（パブリック）。
     */
    visibility: WorldVisibilitySchema.optional(),
    /**
     * 作者のサーバーで公開範囲を確かめられなかった（正規の URL が 429・5xx・時間切れなどで、前に確かめた結果も無い）。
     * 見せはするが、部屋は作らせない（少し待って試し直す）。
     */
    visibilityUnconfirmed: z.literal(true).optional(),
});

export type ResolvedWorld = z.infer<typeof ResolvedWorldSchema>;

/** エディタ内部の lock を YAML に重複保存しない（公開 bundle の lock は別フィールド）。 */
export function withoutWorldLock(definition: WorldDefinition): WorldDefinition {
    const { lock: _lock, ...spec } = definition.spec;
    return { ...definition, spec };
}
