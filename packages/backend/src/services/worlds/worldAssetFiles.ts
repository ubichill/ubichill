/**
 * ワールドに含めた素材（`/api/v1/authors/<handle>/worlds/<名前>.assets/<パス>`）を配るかどうかと配り方。
 * 読む側はワールドの URL の隣から素材の URL を決めるので、このサーバーのワールドの素材はこのサーバーが配る（ほかのサーバーも同じ URL で読む）。
 * 配るのは定義の `spec.assets` に書いたパスだけ。URL の `?v=`（読む側が中身のハッシュから作る印）があれば、今配る中身の
 * ものでなければ配らない（ローリング更新の途中や、次の版のハッシュを先に読んだ要求で、古い中身を新しい URL で CDN に cache させない）。
 * - リポジトリのワールド: YAML の隣の `<名前>.assets/<パス>` のファイル。人が直すので、中身のハッシュが定義と合うときだけ配る
 * - DB のワールド: 素材はドライブにある（パスはドライブのファイル名）。配信は `/api/v1/assets/` の 1 か所に回す
 */
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { type AssetPathType, assetTypeOf, isAssetPath } from '@ubichill/core-components';
import {
    assetVersionOf,
    driveHashOfIntegrity,
    integrityOfDriveHash,
    worldAssetFileOf,
    worldAssetPath,
} from '@ubichill/shared';
import { setBounded } from '../../utils/boundedMap';

/** 素材を配るワールド（作者の ID と名前から探した、配っているもの） */
export type WorldAssetHost =
    /** リポジトリ（worlds/）のワールド。definition は YAML を読んだままの値 */
    | { kind: 'repository'; definition: unknown; assetsDir: string }
    /** DB のワールド。definition は配っている中身（公開中の版か、未公開なら下書き） */
    | { kind: 'hosted'; worldId: string; definition: unknown };

export type WorldAssetDelivery =
    /** root の中の path のファイルを配る（integrity は確かめたハッシュ） */
    | { kind: 'file'; root: string; path: string; contentType: AssetPathType; integrity: string }
    /** ドライブの素材の URL（このサーバーの origin の中のパス）へ回す（integrity はファイル名のハッシュ） */
    | { kind: 'drive'; location: string; integrity: string };

export interface WorldAssetFileStat {
    size: number;
    mtimeMs: number;
}

export interface WorldAssetFilesDeps {
    /** 作者の ID と名前（以前の名前も）から、配っているワールド。無い・配っていなければ undefined */
    locate(handle: string, name: string): Promise<WorldAssetHost | undefined>;
    /** DB のワールドの残っている版の定義（前の版で動いている部屋は、今の版から外した素材も読む） */
    retainedDefinitions(worldId: string): Promise<readonly unknown[]>;
    /** 普通のファイルなら大きさと更新時刻。無い・ファイルでなければ undefined */
    stat(filePath: string): Promise<WorldAssetFileStat | undefined>;
    /** ファイルの SHA-256（`sha256-<base64>`） */
    digest(filePath: string): Promise<string>;
    /** 定義と食い違うリポジトリのファイル（人が直すもの） */
    report(message: string): void;
    now(): number;
}

/** 覚えておくファイルのハッシュの数（パス・大きさ・更新時刻ごと） */
export const WORLD_ASSET_DIGEST_CACHE_MAX = 500;
/**
 * DB のワールドの、残っている版が書いているドライブの素材を覚える時間と数（ワールドごと）。今の中身に無いパスの要求のたびに
 * 全部の版の定義を DB から読まない（認証の要らない URL なので、でたらめなパスで読ませ続けられる）。版を消した後も
 * この間だけは回すが、回す応答も数分 cache させているので変わらない。
 */
export const RETAINED_ASSETS_TTL_MS = 60 * 1000;
export const RETAINED_ASSETS_CACHE_MAX = 200;
const REPORTED_MAX = 200;
const WORLD_NAME = /^[a-z0-9-]+$/;

/** 生の定義の `spec.assets`（オブジェクトでなければ undefined） */
function assetsOf(definition: unknown): Readonly<Record<string, unknown>> | undefined {
    const assets = (definition as { spec?: { assets?: unknown } } | null | undefined)?.spec?.assets;
    return typeof assets === 'object' && assets !== null && !Array.isArray(assets)
        ? (assets as Record<string, unknown>)
        : undefined;
}

/** 生の定義（保存・配信している値）の `spec.assets` に書いたパスのハッシュ。無ければ undefined */
export function declaredAssetIntegrity(definition: unknown, assetPath: string): string | undefined {
    const assets = assetsOf(definition);
    if (!assets || !Object.hasOwn(assets, assetPath)) return undefined;
    const integrity = assets[assetPath];
    return typeof integrity === 'string' ? integrity : undefined;
}

/** 生の定義が書いているドライブの素材のうち、ハッシュがファイル名と合うもののパス */
function declaredDrivePaths(definition: unknown): string[] {
    return Object.entries(assetsOf(definition) ?? {}).flatMap(([assetPath, integrity]) => {
        const drive = worldAssetFileOf(assetPath);
        return drive && typeof integrity === 'string' && driveHashOfIntegrity(integrity) === drive.hash
            ? [assetPath]
            : [];
    });
}

/**
 * 要求の `?v=` が、配る中身（integrity）の印か。`?v=` の無い要求（印を付けない読む側）は確かめない。
 * 2 つ以上の `v`・文字列でない値は合わないとする。
 */
export const matchesAssetVersion = (requested: unknown, integrity: string): boolean =>
    requested === undefined || requested === assetVersionOf(integrity);

/** {@link WorldAssetFilesDeps.stat} の実体: 普通のファイルの大きさと更新時刻 */
export async function regularFileStat(filePath: string): Promise<WorldAssetFileStat | undefined> {
    const found = await stat(filePath).catch(() => undefined);
    return found?.isFile() ? { size: found.size, mtimeMs: found.mtimeMs } : undefined;
}

/** {@link WorldAssetFilesDeps.digest} の実体: ファイルの SHA-256（全体をメモリに載せずに読む） */
export async function fileIntegrity(filePath: string): Promise<string> {
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(filePath)) hash.update(chunk as Buffer);
    return `sha256-${hash.digest('base64')}`;
}

export function createWorldAssetFiles(deps: WorldAssetFilesDeps) {
    const digests = new Map<string, Promise<string>>();
    const reported = new Map<string, true>();
    const retained = new Map<string, { at: number; paths: Promise<ReadonlySet<string>> }>();

    /** 同じ中身（パス・大きさ・更新時刻が同じ）は読み直さない。同時の要求も 1 回の読み込みにまとめる */
    const digestOf = (filePath: string, stat: WorldAssetFileStat): Promise<string> => {
        const key = `${filePath}\0${stat.size}\0${stat.mtimeMs}`;
        const cached = digests.get(key);
        if (cached) return cached;
        const pending = deps.digest(filePath);
        setBounded(digests, key, pending, WORLD_ASSET_DIGEST_CACHE_MAX);
        // 読めなかったものは覚えない（次の要求で読み直す）
        pending.catch(() => {
            if (digests.get(key) === pending) digests.delete(key);
        });
        return pending;
    };

    /** 残っている版が書いているドライブの素材のパス。同時の要求も 1 回の読み込みにまとめ、読めなかったものは覚えない */
    const retainedDrivePaths = (worldId: string): Promise<ReadonlySet<string>> => {
        const cached = retained.get(worldId);
        if (cached && deps.now() - cached.at < RETAINED_ASSETS_TTL_MS) return cached.paths;
        const paths = deps
            .retainedDefinitions(worldId)
            .then((definitions): ReadonlySet<string> => new Set(definitions.flatMap(declaredDrivePaths)));
        const entry = { at: deps.now(), paths };
        setBounded(retained, worldId, entry, RETAINED_ASSETS_CACHE_MAX);
        paths.catch(() => {
            if (retained.get(worldId) === entry) retained.delete(worldId);
        });
        return paths;
    };

    /** 同じ食い違いを要求のたびにログへ出さない（ファイルか定義が変われば文面が変わり、また出す） */
    const reportOnce = (message: string): void => {
        if (reported.has(message)) return;
        setBounded(reported, message, true, REPORTED_MAX);
        deps.report(message);
    };

    const repositoryFile = async (
        host: Extract<WorldAssetHost, { kind: 'repository' }>,
        assetPath: string,
    ): Promise<WorldAssetDelivery | undefined> => {
        const integrity = declaredAssetIntegrity(host.definition, assetPath);
        const contentType = assetTypeOf(assetPath);
        if (!integrity || !contentType) return undefined;
        const root = path.resolve(host.assetsDir);
        const filePath = path.resolve(root, assetPath);
        // isAssetPath が `..` を断っているが、置き場所の外を読まないことはここでも確かめる
        if (!filePath.startsWith(`${root}${path.sep}`)) return undefined;
        const stat = await deps.stat(filePath);
        if (!stat) {
            reportOnce(`ワールドの素材 ${filePath} がありません（spec.assets に ${integrity} で書いてあります）`);
            return undefined;
        }
        const actual = await digestOf(filePath, stat).catch(() => undefined);
        if (actual === undefined) return undefined;
        if (actual !== integrity) {
            reportOnce(
                `ワールドの素材 ${filePath} のハッシュ ${actual} が spec.assets の ${integrity} と合わないため配りません（${stat.size} バイト・更新 ${new Date(stat.mtimeMs).toISOString()}）`,
            );
            return undefined;
        }
        return { kind: 'file', root, path: assetPath, contentType, integrity };
    };

    const driveAsset = async (
        host: Extract<WorldAssetHost, { kind: 'hosted' }>,
        assetPath: string,
    ): Promise<WorldAssetDelivery | undefined> => {
        const drive = worldAssetFileOf(assetPath);
        if (!drive) return undefined;
        const declares = (definition: unknown): boolean => {
            const integrity = declaredAssetIntegrity(definition, assetPath);
            return integrity !== undefined && driveHashOfIntegrity(integrity) === drive.hash;
        };
        const declared = declares(host.definition) || (await retainedDrivePaths(host.worldId)).has(assetPath);
        return declared
            ? {
                  kind: 'drive',
                  location: worldAssetPath(drive.hash, drive.contentType),
                  integrity: integrityOfDriveHash(drive.hash),
              }
            : undefined;
    };

    return {
        /**
         * 配る素材と配り方。配らないもの（パスが不正・定義に無い・中身が合わない・`?v=` が今の中身のものでない）は undefined。
         * requestedVersion は要求の `?v=` の値そのまま（無ければ undefined）。
         */
        async find(
            handle: string,
            name: string,
            assetPath: string,
            requestedVersion?: unknown,
        ): Promise<WorldAssetDelivery | undefined> {
            if (!WORLD_NAME.test(name) || !isAssetPath(assetPath)) return undefined;
            const host = await deps.locate(handle, name);
            if (!host) return undefined;
            const delivery =
                host.kind === 'repository' ? await repositoryFile(host, assetPath) : await driveAsset(host, assetPath);
            return delivery && matchesAssetVersion(requestedVersion, delivery.integrity) ? delivery : undefined;
        },
    };
}

export type WorldAssetFiles = ReturnType<typeof createWorldAssetFiles>;
