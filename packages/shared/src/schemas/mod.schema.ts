import { z } from 'zod';
import { OVERLAY_MODES } from '../mod/entities';
import { PackagePrefabsSchema } from '../mod/prefab';
import { ComponentTypeSchema, TransformSchema } from './world.schema';

// ============================================
// Mod Manifest スキーマ
//
// 設計:
// - 1 つの Mod は複数の Component を配布できる
// - Component 名は `modId:componentName` 形式で参照される
// - Worker 起動を伴う Component は `src` (build 時) / `workerUrl` (runtime) を持つ
// - データ専用 Component（worker なし）は `dataFields` だけ宣言できる
// ============================================

/**
 * Inspector で必ず表示する data フィールドの仕様。
 * 旧 `useAvailableEntityKinds.DataFieldSpec` と互換。
 */
export const ComponentDataFieldSpecSchema = z.discriminatedUnion('type', [
    z.object({
        type: z.literal('string'),
        default: z.string().optional(),
        multiline: z.boolean().optional(),
        placeholder: z.string().optional(),
        label: z.string().optional(),
        help: z.string().optional(),
    }),
    z.object({
        type: z.literal('number'),
        default: z.number().optional(),
        min: z.number().optional(),
        max: z.number().optional(),
        step: z.number().optional(),
        label: z.string().optional(),
        help: z.string().optional(),
    }),
    z.object({
        type: z.literal('boolean'),
        default: z.boolean().optional(),
        label: z.string().optional(),
        help: z.string().optional(),
    }),
    z.object({
        type: z.literal('color'),
        default: z.string().optional(),
        label: z.string().optional(),
        help: z.string().optional(),
    }),
    z.object({
        type: z.literal('url'),
        default: z.string().optional(),
        placeholder: z.string().optional(),
        label: z.string().optional(),
        help: z.string().optional(),
    }),
    z.object({
        type: z.literal('enum'),
        default: z.string().optional(),
        options: z.array(z.string()),
        label: z.string().optional(),
        help: z.string().optional(),
    }),
    z.object({
        type: z.literal('json'),
        default: z.unknown().optional(),
        label: z.string().optional(),
        help: z.string().optional(),
    }),
    z.object({
        type: z.literal('array'),
        default: z.array(z.unknown()).optional(),
        // item は要素1つ分の field 仕様マップ（フロントの DataFields と同形）。
        // 再帰 zod を避けるため item は緩く受け、厳密な型はフロントの DataFieldSpec が担う。
        item: z.record(z.string(), z.unknown()),
        label: z.string().optional(),
        help: z.string().optional(),
    }),
    // 他 Entity（単体）への参照。値は entityId。World Editor で Hierarchy からの D&D で指定する。
    // access: 'read'（既定）は読み取りのみ、'write' は参照先への更新も許可する。削除は不可。
    // component: 参照先が持つべき Component 型。Editor はこの型を持つ Entity だけを受け付け、
    // Ubi.event.emit(..., { ref }) はこの型の Component に届く。required: 未設定をワールドの問題にする。
    z.object({
        type: z.literal('entityRef'),
        default: z.string().optional(),
        access: z.enum(['read', 'write']).optional(),
        component: ComponentTypeSchema.optional(),
        required: z.boolean().optional(),
        label: z.string().optional(),
        help: z.string().optional(),
    }),
    // 他 Entity（複数）への参照。値は entityId の配列。access・component・required の意味は entityRef と同じ
    // （required は 1 つ以上）。
    z.object({
        type: z.literal('entityRefArray'),
        default: z.array(z.string()).optional(),
        access: z.enum(['read', 'write']).optional(),
        component: ComponentTypeSchema.optional(),
        required: z.boolean().optional(),
        label: z.string().optional(),
        help: z.string().optional(),
    }),
]);

export type ComponentDataFieldSpec = z.infer<typeof ComponentDataFieldSpecSchema>;

/**
 * Component manifest の共通メタ（worker の指し方 = `src` / `workerUrl` を除く）。
 * ソース形式と runtime versioned 形式で共有する。
 * - `watchScope`:
 *   - 'entity'   : 自 GameObject 内のみ
 *   - 'subtree'  : 自 GameObject + その子孫 (default、Unity の GetComponentsInChildren 相当)
 *   - 'parent'   : 自 GameObject + その祖先 (子から親の Component を読む場合に使用)
 *   - 'world'    : ワールド全体
 * - `thumbnail`: アセット相対パス。エディタでこの Component の見た目として出す画像（hash は assetIntegrity で固定される）。
 */
const ComponentManifestMetaSchema = z.object({
    capabilities: z.array(z.string()).optional(),
    canvasTargets: z.array(z.string()).optional(),
    mediaTargets: z.array(z.string()).optional(),
    watchEntityTypes: z.array(z.string()).optional(),
    watchScope: z.enum(['entity', 'subtree', 'parent', 'world']).optional(),
    thumbnail: z.string().optional(),
    defaultTransform: TransformSchema.partial().optional(),
    dataFields: z.record(z.string(), ComponentDataFieldSpecSchema).optional(),
    displayName: z.string().optional(),
    /** Worker を持たないデータ専用 Component（mod が spawn して持ち回る。例: pen:stroke）。workerUrl を持たない。 */
    dataOnly: z.boolean().optional(),
    singleton: z.boolean().optional(),
    overlay: z.union([z.boolean(), z.enum(OVERLAY_MODES)]).optional(),
    /**
     * 部品の種類（`COMPONENT_CATEGORIES`）。省略すると、エディタが描き方から決める。
     * 値はここでは制限しない（種類を足しても古い Host が mod ごと断らないように）。知らない値は読む側が無いものとして扱い、
     * 書き間違いは `ubichill build` が止める。
     */
    category: z.unknown().optional(),
});

/**
 * ソース `mod.json` の Component エントリ。worker は `src`（TS パス、build 時）で指す。
 * `src` を持たないものはデータ専用 Component。
 */
export const ComponentManifestEntrySchema = ComponentManifestMetaSchema.extend({
    src: z.string().optional(),
});

export type ComponentManifestEntry = z.infer<typeof ComponentManifestEntrySchema>;

/**
 * runtime versioned manifest の Component エントリ。worker は `workerUrl`（ビルド済み JS URL）で指す。
 * build-workers が `src` を除去し `workerUrl` を付与して生成する（`src` は持たない）。
 */
export const VersionedComponentManifestEntrySchema = ComponentManifestMetaSchema.extend({
    workerUrl: z.string().optional(),
});

export type VersionedComponentManifestEntry = z.infer<typeof VersionedComponentManifestEntrySchema>;

/**
 * `mods/<name>/mod.json` のソース形式。
 * build-workers.mjs が読み、`packages/frontend/public/mods/<name>/v<ver>/manifest.json` を生成する。
 */
export const ModManifestSchema = z.object({
    id: z.string(),
    name: z.string().optional(),
    version: z.string(),
    components: z.record(z.string(), ComponentManifestEntrySchema).default({}),
});

export type ModManifest = z.infer<typeof ModManifestSchema>;

/**
 * versioned manifest（runtime 用）。ソース形式と違い、各 Component は `src` ではなく
 * `workerUrl`（ビルド済み JS の URL）で worker を指す。
 */
export const ModVersionedManifestSchema = z.object({
    id: z.string(),
    name: z.string().optional(),
    version: z.string(),
    components: z.record(z.string(), VersionedComponentManifestEntrySchema).default({}),
    prefabs: PackagePrefabsSchema.optional(),
    /** mod のサムネイル（assets 内の画像の相対パス。hash は assetIntegrity で固定される）。 */
    thumbnail: z.string().optional(),
    /**
     * mod の説明（package.json の `ubichill.description`）。エディタの一覧と作品ページに出す。
     * 長さはビルドで確かめる。ここで制限すると、長い説明の mod が読み込めなくなるため制限しない。
     */
    description: z.string().optional(),
    /** 同梱アセットの相対パス一覧（versioned ディレクトリ直下からの相対）。 */
    assets: z.array(z.string()).optional(),
    /**
     * 同梱アセットの相対パス → SRI（`sha256-<base64>`）。アセットがある mod だけが持つ。
     * manifest 自体は lock で固定されるので、`Ubi.asset` がこの値と照合すればアセットの中身も固定される。
     */
    assetIntegrity: z.record(z.string(), z.string()).optional(),
});

export type ModVersionedManifest = z.infer<typeof ModVersionedManifestSchema>;
