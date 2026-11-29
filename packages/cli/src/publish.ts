/**
 * `ubichill publish <world.yaml>`: mod の固定（install）・作者アカウント付きの署名・公開を一度に行う。
 *
 * 本体へ送るのも外部ホストへ置くのも、同じ「world.yaml・lock・署名」の組（サーバーは中身を書き換えない）。
 * - 本体へ公開（既定）: 組を PUT /api/v1/worlds で送る。作者 + metadata.name で同じワールドかが決まるので、
 *   初回の作成と以後の更新は同じ呼び出し（手元に対応を記録しない）。共有 URL は `/@ID/metadata.name`。
 * - 外部ホストへ公開（`--out=<dir>`）: 組を world.yaml / .lock.json / .sig.json として書き出す（GitHub Pages など）。
 *   ワールドに含めた素材（spec.assets）も、ハッシュを確かめてから `<dir>/<名前>.assets/` に書き出す。
 * 署名には `ubichill login`（CI は UBICHILL_CREDENTIALS）の鍵と作者アカウントを使う。
 * 本体が配れる素材はドライブのファイル（エディタで上げた素材）だけなので、手元の素材を含むワールドは --out で置く。
 */
import { basename, dirname, join, resolve } from 'node:path';
import { assetIntegrityOf, referencedAssetPaths, worldAssetPathOf } from '@ubichill/loader/world-assets';
import {
    describeCoreComponentProblem,
    findCoreComponentProblems,
    hostedAssetProblems,
    signWorld,
    unpinnedModsOf,
    type WorldDefinition,
    WorldDefinitionSchema,
    type WorldDocument,
    type WorldSigningKey,
    worldAssetFileOf,
    worldPublishProblem,
    worldShareUrl,
} from '@ubichill/shared';
import type { Logger } from '@ubichill/terminal';
import type { Credential } from './credentials.ts';
import { normalizePublicUrl, registerExternalWorks } from './registerWorks.ts';

export interface PublishFs {
    readText: (path: string) => string | undefined;
    writeText: (path: string, text: string) => void;
    /** 素材を読む（無ければ undefined） */
    readBytes: (path: string) => Uint8Array | undefined;
    writeBytes: (path: string, bytes: Uint8Array) => void;
    mkdir: (path: string) => void;
}

export interface PublishDeps {
    fs: PublishFs;
    /** 認証付きで本体の API を呼ぶ。 */
    request: (
        method: 'GET' | 'POST' | 'PUT' | 'DELETE',
        path: string,
        body?: unknown,
    ) => Promise<{ status: number; body: Record<string, unknown> }>;
    key: WorldSigningKey;
    crypto: Parameters<typeof signWorld>[2];
    parseYaml: (text: string) => unknown;
    log: Logger;
}

export interface PublishOptions {
    worldPath: string;
    credential: Credential;
    /** 外部ホスト向けに書き出す先（指定が無ければ本体へ公開）。 */
    outDir?: string;
    /**
     * 書き出したファイルを公開する場所（`--out` の中身を置く URL）。指定するとユーザーページに登録する
     * （`<publicUrl>/<world>.yaml`）。
     */
    publicUrl?: string;
    /** 登録できなければ失敗にする（`--require-registration`）。 */
    requireRegistration?: boolean;
}

const lockPathFor = (worldPath: string) => worldPath.replace(/\.ya?ml$/i, '.lock.json');

function errorOf(res: { status: number; body: Record<string, unknown> }, fallback: string): Error {
    return new Error(typeof res.body.error === 'string' ? res.body.error : `${fallback}（HTTP ${res.status}）`);
}

/** 署名できない理由（無ければ null）。lock に固定されていない mod がある署名は無効になるので、送る前に止める。 */
export function unpublishableReason(doc: WorldDocument): string | null {
    // 読む側は検証に通らない定義を断るので、署名する前に止める（spec.assets に無い素材の参照・版の誤りを含む）
    const parsed = WorldDefinitionSchema.safeParse(doc.definition);
    if (!parsed.success) {
        const issues = parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);
        const assets = issues.some((issue) => issue.includes('spec.assets') || issue.startsWith('apiVersion'));
        return `ワールドの定義が正しくありません: ${issues.join(' / ')}${assets ? '（ubichill install で spec.assets と apiVersion を書き直せます）' : ''}`;
    }
    const unpinned = unpinnedModsOf(doc);
    if (unpinned === null) return 'lock を解釈できないため mod の固定を確認できません';
    if (unpinned.length > 0) return `lock に固定されていない mod があります: ${unpinned.join(', ')}`;
    // 読む側は知らない部品を黙って使わないので、書き間違いのまま公開させない
    const problems = findCoreComponentProblems(parsed.data.spec.initialEntities);
    if (problems.length > 0)
        return `この版の ubichill に無い部品・項目があります。書き間違いを直すか、CLI を新しくしてください: ${problems
            .map((problem) => `${problem.entityId}: ${describeCoreComponentProblem(problem)}`)
            .join(' / ')}`;
    return worldPublishProblem(parsed.data.spec);
}

const SERVER_ASSETS_GUIDANCE =
    '素材を含むワールドは --out で外部ホストに置いてください。本体へ公開できるのは、エディタで上げた素材だけです';

const serverAssetsError = (problems: readonly string[]): Error =>
    new Error(`公開できません: ${SERVER_ASSETS_GUIDANCE}\n${problems.map((problem) => `  ${problem}`).join('\n')}`);

/**
 * 本体へ公開する前に（install で YAML を書き直す前に）、参照している素材が本体に置けるかを確かめる。
 * 置けるのはドライブのファイル名（`<hash>.webp` など）の素材だけ。
 */
export function assertServerAssets(raw: unknown): void {
    const problems = referencedAssetPaths(raw)
        .filter((path) => !worldAssetFileOf(path))
        .map((path) => `素材 ${path} は手元のファイルです（本体はエディタで上げた素材だけを配れます）`);
    if (problems.length > 0) throw serverAssetsError(problems);
}

function readLocal(deps: PublishDeps, worldPath: string) {
    const yamlText = deps.fs.readText(worldPath);
    if (yamlText === undefined) throw new Error(`${worldPath} が見つかりません`);
    const lockText = deps.fs.readText(lockPathFor(worldPath));
    const lock = lockText === undefined ? null : (JSON.parse(lockText) as unknown);
    return { yamlText, lockText, lock, doc: { definition: deps.parseYaml(yamlText), lock } as WorldDocument };
}

/**
 * 外部ホスト向けに署名する前に、サーバーで公開環境とアカウントを確かめる（`--out` はサーバーに何も送らないため）。
 * - 確かめるとサーバーに「最終利用」が残る（使っている CI が「未使用」「長く使われていません」に見えないように）
 * - 公開環境が取り消されていれば止める（取り消した鍵の署名は、配信先で作者が付かない）
 * - サーバーのアカウントが認証情報と違えば止める
 * サーバーに届かないときは `unreachable`（署名はサーバーなしでも正しく作れるので、呼び出し側は警告して続ける）。
 */
export async function confirmEnvironment(
    deps: Pick<PublishDeps, 'request'>,
    credential: Pick<Credential, 'account' | 'server'>,
): Promise<'confirmed' | 'unreachable'> {
    const res = await deps.request('GET', '/api/v1/users/me').catch(() => undefined);
    if (!res || res.status >= 500) return 'unreachable';
    if (res.status === 401) {
        throw new Error(
            'この公開環境は取り消されているか、トークンが無効です。ubichill login（CI は ubichill ci create）でやり直してください',
        );
    }
    if (res.status !== 200) throw errorOf(res, 'アカウントを確認できませんでした');
    if (res.body.author !== credential.account) {
        throw new Error(
            `${credential.server} のアカウント（${String(res.body.author ?? 'ID 未設定')}）が認証情報（${credential.account}）と一致しません`,
        );
    }
    return 'confirmed';
}

/** 公開できると確かめた手元の組。 */
function publishableLocal(deps: PublishDeps, worldPath: string) {
    const local = readLocal(deps, worldPath);
    const reason = unpublishableReason(local.doc);
    if (reason) throw new Error(`公開できません: ${reason}`);
    const definition: WorldDefinition = WorldDefinitionSchema.parse(local.doc.definition);
    return { ...local, definition };
}

/** 作者付きの署名を足した組。 */
async function signedBundle(deps: PublishDeps, options: PublishOptions, local: ReturnType<typeof publishableLocal>) {
    const signature = await signWorld(local.doc, deps.key, deps.crypto, { author: options.credential.account });
    return { ...local, signature };
}

interface BundledAsset {
    path: string;
    source: string;
    bytes: Uint8Array;
}

/** 書き出す素材。ファイルが無い・中身がハッシュと違えば、何も書き出す前に止める（署名が守るのはハッシュだけ） */
function bundledAssets(deps: PublishDeps, worldPath: string, assets: Readonly<Record<string, string>>): BundledAsset[] {
    const files = Object.entries(assets).map(([path, integrity]) => {
        const source = worldAssetPathOf(worldPath, path);
        const bytes = deps.fs.readBytes(source);
        return { path, source, bytes, matches: bytes !== undefined && assetIntegrityOf(bytes) === integrity };
    });
    const missing = files.filter((file) => file.bytes === undefined).map((file) => file.source);
    if (missing.length > 0)
        throw new Error(
            `公開できません: 素材のファイルがありません: ${missing.join(', ')}\n外部ホストに置くワールドは、素材のファイルを隣の .assets/ に置いてください`,
        );
    const changed = files.filter((file) => !file.matches).map((file) => file.source);
    if (changed.length > 0)
        throw new Error(
            `公開できません: 素材の中身が spec.assets のハッシュと合いません: ${changed.join(', ')}\nubichill install で書き直してください`,
        );
    return files.flatMap(({ path, source, bytes }) => (bytes ? [{ path, source, bytes }] : []));
}

/** 外部ホスト向け: 署名済みの 3 ファイルと素材を書き出す。 */
async function publishToDirectory(deps: PublishDeps, options: PublishOptions & { outDir: string }): Promise<string> {
    const local = publishableLocal(deps, options.worldPath);
    const assets = bundledAssets(deps, options.worldPath, local.definition.spec.assets ?? {});
    const bundle = await signedBundle(deps, options, local);
    const name = basename(options.worldPath);
    deps.fs.mkdir(options.outDir);
    const outWorld = join(options.outDir, name);
    deps.fs.writeText(outWorld, bundle.yamlText);
    if (bundle.lockText !== undefined) deps.fs.writeText(lockPathFor(outWorld), bundle.lockText);
    deps.fs.writeText(outWorld.replace(/\.ya?ml$/i, '.sig.json'), `${JSON.stringify(bundle.signature, null, 2)}\n`);
    for (const asset of assets) {
        const target = worldAssetPathOf(outWorld, asset.path);
        // 書き出し先が元の場所（CI の `publish worlds/*.yaml --out=worlds`）なら写さない
        if (resolve(target) === resolve(asset.source)) continue;
        deps.fs.mkdir(dirname(target));
        deps.fs.writeBytes(target, asset.bytes);
    }
    deps.log.success(
        `${outWorld} と .lock.json / .sig.json${assets.length > 0 ? ` / 素材 ${assets.length} 個` : ''} を書き出しました`,
        `作者 @${options.credential.account}`,
    );
    if (options.publicUrl) {
        const url = `${normalizePublicUrl(options.publicUrl)}/${name}`;
        await registerExternalWorks(
            (method, path, body) => deps.request(method, path, body),
            [{ kind: 'world', url, yaml: bundle.yamlText, lock: bundle.lock, signature: bundle.signature }],
            deps.log,
            { required: options.requireRegistration },
        );
    }
    return outWorld;
}

/** 本体へ: 同じ組をそのまま送る。 */
async function publishToServer(deps: PublishDeps, options: PublishOptions): Promise<string> {
    const local = publishableLocal(deps, options.worldPath);
    const problems = hostedAssetProblems(local.definition);
    if (problems.length > 0) throw serverAssetsError(problems);
    const bundle = await signedBundle(deps, options, local);
    const saved = await deps.request('PUT', '/api/v1/worlds', {
        yaml: bundle.yamlText,
        lock: bundle.lock,
        signature: bundle.signature,
    });
    if (saved.status !== 200 || typeof saved.body.url !== 'string') throw errorOf(saved, '公開できませんでした');
    // 共有 URL（/@ID/名前）。名前は world.yaml の metadata.name
    const url = worldShareUrl(saved.body.url);
    deps.log.success(`公開しました: ${url}`, `作者 @${options.credential.account}`);
    return url;
}

export function publish(deps: PublishDeps, options: PublishOptions): Promise<string> {
    return options.outDir
        ? publishToDirectory(deps, { ...options, outDir: options.outDir })
        : publishToServer(deps, options);
}
