/**
 * 依存解決＋ロック生成ロジック（Node 専用）。ワールド YAML から mod 完全性ロックを生成し、
 * 兄弟ファイル `<world>.lock.json` に書き出す（分離方針＝YAML には埋めない）。
 *
 * 直接実行の入口は持たない（純粋なライブラリ関数）。CLI としての実行は
 * `packages/cli`（`ubichill install` サブコマンド）に一本化されている。
 *
 * getLockEntry の transport（mod 毎に切り替わる、`createDependencyAwareLockEntryGetter` が振り分け）:
 *   - world YAML の `dependencies[].source` に `url` がある mod → その `url` から HTTP 取得
 *     （`ModLockEntry.baseUrl` に焼き込み、実行時 acquireMod がその mod だけ別ホストから読む）。
 *   - `dependencies[].source.version` が pin されている mod              → 最新ポインタを経由せず
 *     そのバージョンを直接取得する。
 *   - `--base-url` 指定時、上記以外の mod                                → その URL から HTTP 取得。
 *   - それ以外（既定 / `--mods-dir`）                                    → ローカルの mods ディレクトリ
 *     （`ubichill build` 出力）から fs 読取。
 *
 * 外部配布する world は dependency ごとに `source.url` を書くのが標準。これにより
 * `ubichill install world.yaml` だけで、別レジストリの mod を混在させた portable な lock を作れる。
 * `--base-url` / `--mods-dir` は URL 未指定 dependency の fallback（単一レジストリやHostモノレポ用）。
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
    assertCapabilityUpdate,
    lockedMods,
    type ModLockEntry,
    ModLockEntrySchema,
    ModLockSchema,
    requiredLockModIds,
    WorldDefinitionSchema,
} from '@ubichill/shared';
import type { Logger } from '@ubichill/terminal';
import yaml from 'yaml';
import {
    buildWorldLock,
    createDependencyAwareLockEntryGetter,
    createHttpLockEntryGetter,
    type LockEntryGetter,
} from './buildWorldLock.ts';
import {
    describeAssetDrift,
    describeMissingAssets,
    readWorldAssets,
    withWorldAssets,
    worldAssetsOptionsOf,
} from './worldAssets.ts';
import { writeWorldFiles } from './worldFiles.ts';
import { pinWorldYaml, writeWorldAssetsYaml } from './worldPins.ts';

function argValue(argv: string[], name: string): string | undefined {
    const hit = argv.find((a) => a.startsWith(`--${name}=`));
    return hit?.slice(name.length + 3);
}

/**
 * mods ディレクトリ（`ubichill build` 出力）から lock.json 断片を fs で読む getter。
 * `pinnedVersion` が無ければ `mod.json`（最新ポインタ）から version を引く。
 */
function createFsLockEntryGetter(modsDir: string): LockEntryGetter {
    return async (modId, pinnedVersion) => {
        let version = pinnedVersion;
        if (!version) {
            const indexPath = join(modsDir, modId, 'mod.json');
            if (!existsSync(indexPath)) return null;
            version = (JSON.parse(readFileSync(indexPath, 'utf-8')) as { version?: string }).version;
        }
        if (!version) return null;
        const lockPath = join(modsDir, modId, `v${version}`, 'lock.json');
        if (!existsSync(lockPath)) return null;
        const parsed = ModLockEntrySchema.safeParse(JSON.parse(readFileSync(lockPath, 'utf-8')));
        return parsed.success ? (parsed.data as ModLockEntry) : null;
    };
}

/**
 * `argv`（サブコマンド名を除いた残り引数）から依存を解決しロックを生成する。
 * 使い方: `<world.yaml> [--mods-dir=<dir>] [--base-url=<url>] [--out=<path>] [--check]`。
 * 署名はしない（`ubichill publish` が固定と署名をまとめて行う）。lock を変えたら署名し直しが要る。
 * `dependencies[].source.version` が pin されていればそのバージョンを固定して取得する。
 * 'latest'（と省略）の依存は最新版を取り、その版を world.yaml に書いて固定する。ubichill の版（spec.requires）が無ければ今の版で固定する。
 * `--mods-dir` 既定は `process.cwd()` 直下の `mods`。ただし外部 world の標準フローでは
 * `dependencies[].source.url` が優先されるため、この暗黙値は参照されない。
 *
 * ワールドに含めた素材（`asset:<パス>`）は YAML の隣の `<名前>.assets/` から読んでハッシュを計算し、spec.assets と
 * apiVersion に書く（参照している分だけ。ファイルが無ければ失敗）。`--require-asset-files` なら、ドライブのファイル名の素材も
 * 手元のファイルを要る（本体のリポジトリのワールド）。
 *
 * `--check`: ファイルを書き換えず、現在の mod ビルドから再計算したロックと既存ファイルを
 * 比較するだけ（CI 用の drift 検出）。素材のハッシュ・apiVersion も今のファイルと比べる。不一致 or ファイル不在なら
 * `process.exitCode = 1` にして返す（意図した「検証失敗」は例外にせず、理由と直し方を出して exitCode だけ立てて終える）。
 */
export async function runInstall(
    argv: string[],
    log: Logger,
    options: { reuseExisting?: boolean } = {},
): Promise<void> {
    const worldPath = argv.find((a) => !a.startsWith('--'));
    if (!worldPath) {
        throw new Error(
            'usage: ubichill install <world.yaml> [--mods-dir=<dir>] [--base-url=<url>] [--out=<path>] [--check]',
        );
    }

    const worldText = readFileSync(worldPath, 'utf-8');
    const raw: unknown = yaml.parse(worldText);
    // スキーマは spec.assets に無い参照を断るので、素材を入れてから検証する
    const assets = readWorldAssets(worldPath, raw, worldAssetsOptionsOf(argv));
    if (assets.missing.length > 0) {
        log.error(describeMissingAssets(worldPath, assets.missing));
        process.exitCode = 1;
        return;
    }
    const def = WorldDefinitionSchema.parse(withWorldAssets(raw, assets.update));
    const outPath = argValue(argv, 'out') ?? worldPath.replace(/\.ya?ml$/i, '.lock.json');
    const previousText = existsSync(outPath) ? readFileSync(outPath, 'utf8') : null;
    const previous = previousText ? ModLockSchema.parse(JSON.parse(previousText)) : undefined;
    // dependencies だけに書いた mod も実行中に生成され得るので固定する（署名の有効条件と同じ集合）。
    const modIds = requiredLockModIds(def.spec);

    const baseUrl = argValue(argv, 'base-url');
    const modsDir = argValue(argv, 'mods-dir')
        ? resolve(argValue(argv, 'mods-dir') as string)
        : join(process.cwd(), 'mods');
    const fallbackGetter = baseUrl ? createHttpLockEntryGetter(baseUrl) : createFsLockEntryGetter(modsDir);
    const getLockEntry = createDependencyAwareLockEntryGetter(
        def.spec.dependencies,
        fallbackGetter,
        undefined,
        options.reuseExisting && !argv.includes('--check') ? previous : undefined,
    );

    const lock = await buildWorldLock(modIds, getLockEntry);
    const nextJson = `${JSON.stringify(lock, null, 2)}\n`;

    const lockedIds = Object.keys(lockedMods(lock));
    const missing = modIds.filter((id) => !lockedIds.includes(id));

    // 不完全な lock は外部 provenance で実行時拒否されるうえ、コミットされると原因が分かりにくい。
    // 成功扱いで部分 lock を書かず、dependency.source.url または明示 fallback を要求する。
    if (missing.length > 0) {
        const fallbackHint = baseUrl
            ? `--base-url=${baseUrl}`
            : argv.some((a) => a.startsWith('--mods-dir='))
              ? `--mods-dir=${modsDir}`
              : '既定の ./mods';
        log.error(
            `lock を取得できない mod: ${missing.join(', ')}\n` +
                `外部 mod は world.yaml の dependencies[].source.url を指定してください（今の fallback: ${fallbackHint}）`,
        );
        process.exitCode = 1;
        return;
    }

    const assetsText = writeWorldAssetsYaml(worldText, assets.update);
    const pinnedText = pinWorldYaml(assetsText, lock);

    if (argv.includes('--check')) {
        const current = existsSync(outPath) ? readFileSync(outPath, 'utf-8') : null;
        if (assetsText !== worldText) {
            const drift = describeAssetDrift(raw, assets.update);
            log.error(
                `${worldPath} の spec.assets・apiVersion が素材のファイルと合いません\n` +
                    `${drift.map((line) => `  ${line}`).join('\n')}\n` +
                    `ubichill install ${worldPath} --mods-dir=${modsDir} で書き直してください`,
            );
            process.exitCode = 1;
            return;
        }
        if (pinWorldYaml(worldText, lock) !== worldText) {
            log.error(
                `${worldPath} に固定していない版があります（latest か、ubichill の版が無い）\n` +
                    `ubichill install ${worldPath} --mods-dir=${modsDir} で固定してください`,
            );
            process.exitCode = 1;
            return;
        }
        if (current !== nextJson) {
            log.error(
                `${outPath} が今の mod のビルドと一致しません（古いか、まだ作っていない）\n` +
                    `ubichill install ${worldPath} --mods-dir=${modsDir} で作り直してください`,
            );
            process.exitCode = 1;
            return;
        }
        log.success(
            `${outPath} は今の mod のビルドと一致しています`,
            installSummary(lockedIds.length, modIds.length, assets.update.assets),
        );
        return;
    }

    assertCapabilityUpdate(previous, lock, argv.includes('--accept-capabilities'));
    writeWorldFiles([
        ...(pinnedText === worldText ? [] : [{ path: worldPath, text: pinnedText, expected: worldText }]),
        { path: outPath, text: nextJson, expected: previousText },
    ]);
    const written = [
        ...(pinnedText !== assetsText ? ['版'] : []),
        ...(assetsText !== worldText ? ['素材のハッシュ'] : []),
    ];
    log.success(
        `${outPath} に mod を固定しました`,
        `${installSummary(lockedIds.length, modIds.length, assets.update.assets)}${written.length > 0 ? `。${worldPath} に${written.join('と')}を書きました` : ''}`,
    );
}

const installSummary = (locked: number, required: number, assets: Readonly<Record<string, string>>): string => {
    const count = Object.keys(assets).length;
    return `mod ${locked}/${required}${count > 0 ? `  素材 ${count}` : ''}`;
};
