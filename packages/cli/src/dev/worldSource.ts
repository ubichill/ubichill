/**
 * dev で動かす world.yaml を読む（横の `.lock.json` と、隣の `<名前>.assets/` の素材も）。
 *
 * 素材は spec.assets を手元のファイルで埋めて動かす（ubichill install を待たずに試せる。YAML は書き換えない）。
 * ワールドの URL は dev サーバーの http の URL にし、読む側が決める素材の URL（隣の `<名前>.assets/<パス>`）に
 * dev サーバーが手元のファイルで答える。URL には素材の中身から決めた世代を入れ、素材を直したらブラウザが取り直すようにする。
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { basename } from 'node:path';
import {
    describeAssetDrift,
    missingAssetsProblem,
    readWorldAssets,
    withWorldAssets,
} from '@ubichill/loader/world-assets';
import { type ModLock, ModLockSchema } from '@ubichill/shared';
import yaml from 'yaml';
import { WorldError, type WorldSource } from './pipeline.ts';
import { DEV_WORLD_PATH } from './routes.ts';
import { worldLockPath } from './watch.ts';

/** 素材の世代（パスとハッシュから決める URL の 1 要素。素材が変われば URL も変わる） */
export const assetGeneration = (assets: Readonly<Record<string, string>>): string =>
    createHash('sha256').update(JSON.stringify(assets)).digest('base64url').slice(0, 12);

/** dev のワールドの URL（素材の URL はこの隣の `<名前>.assets/` になる） */
export const devWorldUrl = (origin: string, worldPath: string, assets: Readonly<Record<string, string>>): string =>
    `${origin}${DEV_WORLD_PATH}/${assetGeneration(assets)}/${encodeURIComponent(basename(worldPath))}`;

export interface LoadedWorld {
    readonly source: WorldSource;
    /** YAML の spec.assets・apiVersion と手元のファイルの違い（公開の前に ubichill install が要る） */
    readonly drift: readonly string[];
}

/** 横の `.lock.json`（あれば）。壊れていればワールドの診断になる */
function readLock(worldPath: string): ModLock | undefined {
    const lockPath = worldLockPath(worldPath);
    if (!lockPath || !existsSync(lockPath)) return undefined;
    const parsed = (() => {
        try {
            return ModLockSchema.safeParse(JSON.parse(readFileSync(lockPath, 'utf-8')));
        } catch (error) {
            throw new Error(`${basename(lockPath)} が読めません: ${error instanceof Error ? error.message : error}`);
        }
    })();
    if (!parsed.success) throw new Error(`${basename(lockPath)} が lock の形ではありません: ${parsed.error.message}`);
    return parsed.data;
}

/** world.yaml を読み、素材を手元のファイルで埋める。`origin` はワールドの URL に使う dev サーバーのオリジン */
export function readWorldSource(worldPath: string, origin: string): LoadedWorld {
    const lock = readLock(worldPath);
    const written: unknown = yaml.parse(readFileSync(worldPath, 'utf-8'));
    const assets = readWorldAssets(worldPath, written);
    if (assets.missing.length > 0) {
        const problem = missingAssetsProblem(worldPath, assets.missing);
        throw new WorldError(problem.message, `${problem.hint}（置くと読み直します）`);
    }
    return {
        source: {
            raw: withWorldAssets(written, assets.update),
            url: devWorldUrl(origin, worldPath, assets.update.assets),
            ...(lock ? { lock } : {}),
        },
        drift: describeAssetDrift(written, assets.update),
    };
}
