/**
 * ワールドに含めた素材（`spec.assets`）を、YAML の隣の `<名前>.assets/` のファイルから決める（Node 専用: fs・crypto）。
 * 作者は素材を置いて `asset:<パス>` と書くだけにし、ハッシュ（SRI）と形式の版（apiVersion）は install・update が書く。
 * 参照の集め方と版の決め方は @ubichill/shared（assetRefUses・worldApiVersionFor）の規則をそのまま使う。
 *
 * スキーマは spec.assets に無い参照を断るので、検証の前に生の定義から計算する（{@link planWorldAssets}）。
 */
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
    assetRefUses,
    formatIntegrity,
    integrityOfDriveHash,
    migrateLegacyWorldYaml,
    WORLD_API_VERSIONS,
    type WorldApiVersion,
    WorldDefinitionSchema,
    worldApiVersionFor,
    worldAssetFileOf,
} from '@ubichill/shared';

/** 書き込む素材と版。apiVersion が undefined なら版は変えない（知らない版・解釈できない定義） */
export interface WorldAssetsUpdate {
    /** パス → ハッシュ（パスの順）。参照が無ければ空 */
    readonly assets: Readonly<Record<string, string>>;
    readonly apiVersion: WorldApiVersion | undefined;
}

export interface WorldAssetsPlan {
    readonly update: WorldAssetsUpdate;
    /** 参照しているのにファイルの無い素材のパス */
    readonly missing: readonly string[];
}

export type AssetReader = (path: string) => Uint8Array | undefined;

export interface WorldAssetsOptions {
    /**
     * ドライブのファイル名（`<hash>.webp` など）の素材も手元のファイルを要る。本体のリポジトリのワールド（`worlds/`）に使う
     * （本体はリポジトリのワールドの素材をファイルからしか配らないので、名前のハッシュを信じると公開してから 404 になる）
     */
    readonly requireFiles?: boolean;
}

/** YAML の隣の素材の置き場所（`worlds/default.yaml` → `worlds/default.assets`。URL の assetBaseOf と同じ規則） */
export const worldAssetsDirOf = (worldPath: string): string => `${worldPath.replace(/\.ya?ml$/i, '')}.assets`;

/** 素材のファイルの場所（パスの区切りは `/`） */
export const worldAssetPathOf = (worldPath: string, path: string): string =>
    join(worldAssetsDirOf(worldPath), ...path.split('/'));

/** 中身のハッシュ（SRI。mod の同梱アセットの assetIntegrity と同じ書き方） */
export const assetIntegrityOf = (bytes: Uint8Array): string =>
    formatIntegrity(createHash('sha256').update(bytes).digest('base64'));

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

/** spec を検証する（spec.assets の有無の規則は外側にあるので、ここでは参照が載っていなくても通る） */
const parseSpec = (spec: unknown) => WorldDefinitionSchema.shape.spec.safeParse(spec);

/** spec.assets を外した spec（書き直すので、古い・壊れた値で参照の読み取りを止めない） */
function specWithoutAssets(raw: unknown): Record<string, unknown> | undefined {
    const migrated = migrateLegacyWorldYaml(raw);
    if (!isRecord(migrated) || !isRecord(migrated.spec)) return undefined;
    const { assets: _assets, ...spec } = migrated.spec;
    return spec;
}

/** 生の定義が参照している素材のパス（重複なし・パスの順）。spec を解釈できなければ空（誤りは検証で出す） */
export function referencedAssetPaths(raw: unknown): string[] {
    const parsed = parseSpec(specWithoutAssets(raw));
    if (!parsed.success) return [];
    return [...new Set(assetRefUses(parsed.data).map((use) => use.path))].toSorted();
}

/**
 * 参照している素材のハッシュと書く版を決める。ハッシュはファイルの中身から計算する。
 * ドライブのファイル名（エディタで上げた素材 `<hash>.webp` など）は、手元に無ければ名前のハッシュを使う（中身は本体にある）。
 * `requireFiles` なら使わず、ファイルの無い素材にする。
 */
export function planWorldAssets(raw: unknown, read: AssetReader, options: WorldAssetsOptions = {}): WorldAssetsPlan {
    const results = referencedAssetPaths(raw).map((path) => {
        const bytes = read(path);
        const drive = options.requireFiles ? null : worldAssetFileOf(path);
        const integrity = bytes ? assetIntegrityOf(bytes) : drive ? integrityOfDriveHash(drive.hash) : undefined;
        return { path, integrity };
    });
    const assets = Object.fromEntries(
        results.flatMap(({ path, integrity }) => (integrity ? [[path, integrity] as const] : [])),
    );
    return {
        update: { assets, apiVersion: apiVersionOf(raw, assets) },
        missing: results.filter((result) => !result.integrity).map((result) => result.path),
    };
}

/** 書く版。知らない版（新しい ubichill のワールド）は書き換えず、検証で断らせる */
function apiVersionOf(raw: unknown, assets: Readonly<Record<string, string>>): WorldApiVersion | undefined {
    const current = isRecord(raw) ? raw.apiVersion : undefined;
    if (current !== undefined && !WORLD_API_VERSIONS.some((version) => version === current)) return undefined;
    const spec = specWithoutAssets(raw);
    const parsed = parseSpec(spec && Object.keys(assets).length > 0 ? { ...spec, assets } : spec);
    return parsed.success ? worldApiVersionFor({ spec: parsed.data }) : undefined;
}

/** 生の定義に spec.assets と版を入れる（検証はしない。素材が無ければ spec.assets を外す） */
export function withWorldAssets(raw: unknown, update: WorldAssetsUpdate): unknown {
    if (!isRecord(raw) || !isRecord(raw.spec)) return raw;
    const { assets: _assets, ...rest } = raw.spec;
    const spec = Object.keys(update.assets).length > 0 ? { ...rest, assets: { ...update.assets } } : rest;
    return { ...raw, ...(update.apiVersion ? { apiVersion: update.apiVersion } : {}), spec };
}

/** YAML の隣のファイルを読む（無い・ファイルでなければ undefined） */
export function assetFileReader(worldPath: string): AssetReader {
    return (path) => {
        const file = worldAssetPathOf(worldPath, path);
        return statSync(file, { throwIfNoEntry: false })?.isFile() ? readFileSync(file) : undefined;
    };
}

/** YAML の隣のファイルから素材を決める */
export const readWorldAssets = (worldPath: string, raw: unknown, options: WorldAssetsOptions = {}): WorldAssetsPlan =>
    planWorldAssets(raw, assetFileReader(worldPath), options);

/** コマンドの引数から素材の読み方を決める（`--require-asset-files`） */
export const worldAssetsOptionsOf = (argv: readonly string[]): WorldAssetsOptions => ({
    requireFiles: argv.includes('--require-asset-files'),
});

/** 参照している素材のファイルが無いこと（message）と直し方（hint） */
export function missingAssetsProblem(worldPath: string, missing: readonly string[]): { message: string; hint: string } {
    return {
        message: `素材のファイルがありません: ${missing.map((path) => worldAssetPathOf(worldPath, path)).join(', ')}`,
        hint: `${worldAssetsDirOf(worldPath)}/ に置くか、asset: の参照を直してください`,
    };
}

export function describeMissingAssets(worldPath: string, missing: readonly string[]): string {
    const { message, hint } = missingAssetsProblem(worldPath, missing);
    return `${message}\n${hint}`;
}

/** YAML に書いてある spec.assets・版と、書くべきものの違い（人に見せる行。同じなら空） */
export function describeAssetDrift(raw: unknown, update: WorldAssetsUpdate): string[] {
    const spec = isRecord(raw) && isRecord(raw.spec) ? raw.spec : {};
    const current = isRecord(spec.assets) ? spec.assets : {};
    const next = update.assets;
    const missing = Object.keys(next).filter((path) => !Object.hasOwn(current, path));
    const changed = Object.keys(next).filter((path) => Object.hasOwn(current, path) && current[path] !== next[path]);
    const unused = Object.keys(current).filter((path) => !Object.hasOwn(next, path));
    const apiVersion = isRecord(raw) ? raw.apiVersion : undefined;
    return [
        ...(missing.length > 0 ? [`spec.assets に無い素材: ${missing.join(', ')}`] : []),
        ...(changed.length > 0 ? [`中身が変わった素材: ${changed.join(', ')}`] : []),
        ...(unused.length > 0 ? [`参照していない素材: ${unused.join(', ')}`] : []),
        ...(update.apiVersion && apiVersion !== update.apiVersion
            ? [`apiVersion: ${String(apiVersion ?? '（無し）')} → ${update.apiVersion}`]
            : []),
    ];
}

export interface AssetFileProblems {
    /** ファイルの無い素材 */
    readonly missing: readonly string[];
    /** 中身が spec.assets のハッシュと違う素材 */
    readonly changed: readonly string[];
}

/** spec.assets のハッシュとファイルの中身を比べる（公開・verify が使う） */
export function checkAssetFiles(assets: Readonly<Record<string, string>>, read: AssetReader): AssetFileProblems {
    const results = Object.entries(assets).map(([path, integrity]) => {
        const bytes = read(path);
        return { path, state: !bytes ? 'missing' : assetIntegrityOf(bytes) === integrity ? 'ok' : 'changed' };
    });
    return {
        missing: results.filter((r) => r.state === 'missing').map((r) => r.path),
        changed: results.filter((r) => r.state === 'changed').map((r) => r.path),
    };
}
