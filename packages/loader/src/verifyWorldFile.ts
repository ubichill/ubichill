/**
 * ワールドの署名が今の内容に対して有効かを調べる（`ubichill verify <world.yaml>`。Node 専用: fs 依存）。
 * 署名は `ubichill publish`（`ubichill login` / CI は `ubichill ci create` の公開環境）で付ける。
 * ここでは鍵を扱わない。作者アカウントが本当にその鍵の持ち主かは、配信先のサーバーが WebFinger で確かめる。
 * 署名は素材のハッシュ（spec.assets）までしか守らないので、隣の `<名前>.assets/` のファイルがハッシュと合うかも確かめる。
 */
import { existsSync, readFileSync } from 'node:fs';
import { verifyWorldSignature, WorldDefinitionSchema, type WorldDocument, worldAssetFileOf } from '@ubichill/shared';
import type { Logger } from '@ubichill/terminal';
import yaml from 'yaml';
import {
    assetFileReader,
    checkAssetFiles,
    type WorldAssetsOptions,
    worldAssetPathOf,
    worldAssetsOptionsOf,
} from './worldAssets.ts';
import { webWorldCrypto } from './worldCrypto.ts';

const sigPathFor = (worldPath: string): string => worldPath.replace(/\.ya?ml$/i, '.sig.json');

function readWorldDocument(worldPath: string): WorldDocument {
    const lockPath = worldPath.replace(/\.ya?ml$/i, '.lock.json');
    return {
        definition: yaml.parse(readFileSync(worldPath, 'utf-8')) as unknown,
        lock: existsSync(lockPath) ? (JSON.parse(readFileSync(lockPath, 'utf-8')) as unknown) : null,
    };
}

/**
 * 使い方: `<world.yaml> [--require-asset-files]`。兄弟の `.sig.json` が `<world>.yaml` と `.lock.json` の今の内容に対して
 * 有効かを調べる（CI 用）。無効・署名なし・作者アカウントなし・素材のファイルがハッシュと合わないなら `process.exitCode = 1`
 * （作者の付かない署名は公開されないため不合格にする）。`--require-asset-files` なら、ドライブのファイル名の素材も
 * 手元のファイルを要る（本体のリポジトリのワールド）。
 */
export async function runVerifyWorld(argv: string[], log: Logger): Promise<void> {
    const worldPath = argv.find((a) => !a.startsWith('--'));
    if (!worldPath || !/\.ya?ml$/i.test(worldPath)) throw new Error('usage: ubichill verify <world.yaml>');
    const sigPath = sigPathFor(worldPath);
    const signature = existsSync(sigPath) ? (JSON.parse(readFileSync(sigPath, 'utf-8')) as unknown) : undefined;
    const doc = readWorldDocument(worldPath);
    const verdict = await verifyWorldSignature(doc, signature, webWorldCrypto);
    if (verdict.status !== 'verified') {
        const detail = verdict.status === 'invalid' ? verdict.reason : '署名ファイルがありません';
        log.error(`${sigPath} は無効です（${detail}）\nubichill publish で署名し直してください`);
        process.exitCode = 1;
        return;
    }
    const author = (signature as { author?: unknown }).author;
    if (typeof author !== 'string') {
        log.error(
            `${sigPath} に作者アカウントがありません（作者の付かない署名は公開されません）\nubichill publish で署名し直してください`,
        );
        process.exitCode = 1;
        return;
    }
    const assetProblems = worldAssetProblems(worldPath, doc.definition, worldAssetsOptionsOf(argv));
    if (assetProblems.length > 0) {
        log.error(
            `素材のファイルが spec.assets と合いません（署名は有効です）\n${assetProblems.map((line) => `  ${line}`).join('\n')}\n` +
                '素材を戻すか、ubichill install で書き直してから ubichill publish で署名し直してください',
        );
        process.exitCode = 1;
        return;
    }
    log.success(`${sigPath} は有効です`, `作者 @${author}  ${verdict.worldId}`);
}

/** 隣の素材のファイルとハッシュの食い違い。手元に無いドライブの素材（中身は本体にある）は、requireFiles でなければ確かめない */
function worldAssetProblems(worldPath: string, definition: unknown, options: WorldAssetsOptions): string[] {
    const parsed = WorldDefinitionSchema.safeParse(definition);
    const assets = parsed.success ? (parsed.data.spec.assets ?? {}) : {};
    const { missing, changed } = checkAssetFiles(assets, assetFileReader(worldPath));
    const lost = options.requireFiles ? missing : missing.filter((path) => !worldAssetFileOf(path));
    const files = (paths: readonly string[]) => paths.map((path) => worldAssetPathOf(worldPath, path)).join(', ');
    return [
        ...(lost.length > 0 ? [`ファイルが無い: ${files(lost)}`] : []),
        ...(changed.length > 0 ? [`中身が違う: ${files(changed)}`] : []),
    ];
}
