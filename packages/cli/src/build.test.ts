/**
 * build.ts（実ビルド）と @ubichill/loader（実ロード検証）を繋ぐ結合テスト。
 *
 * これまでの単体テストは「build側のhash計算」と「load側のhash照合」を別々のフェイク値で
 * 検証しており、両者が本当に同じ規約で一致するかは手動確認に頼っていた。ここでは実際に
 * `mods/pen` を esbuild でビルドし、生成された本物のバイト列を acquireMod に読ませることで、
 * ビルド→保存→ロードの契約を自動テストとして固定する。
 *
 * リポジトリの実ファイル（packages/frontend/public/mods）は汚さず、一時ディレクトリへビルドする
 * （buildMod の publicModsDir/distModsDir 注入を利用）。
 */

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
    acquireMod,
    buildWorldLock,
    createHttpLockEntryGetter,
    generateSigningKeyPkcs8,
    importSigningKey,
    resetAcquireCaches,
    webWorldCrypto,
} from '@ubichill/loader';
import { type ModLockEntry, verifyModSignature } from '@ubichill/shared';
import { recordingLogger, silentLogger } from '@ubichill/terminal';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
    buildMod,
    componentCategoryProblem,
    dataOnlyEntryFromSource,
    dataOnlyManifestEntry,
    MOD_DESCRIPTION_MAX_LENGTH,
    readModDescription,
    readModVersion,
    retiredComponentRefs,
} from './build.ts';
import { listDirsOnDisk } from './modLayout.ts';
import { publishMods } from './publishMods.ts';
import { verifyAllModLocks, verifyAllModSignatures } from './verify.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));

/** この結合テストは build と lock 照合の契約だけを見る。署名ファイルは置かず、開発用の Host として読む。 */
const unsignedDev = {
    verifySignature: async () => ({ status: 'rejected', reason: 'author-unconfirmed' }) as const,
    allowUnsigned: () => true,
};
const repoRoot = join(__dirname, '..', '..', '..');
const penModDir = join(repoRoot, 'mods', 'pen');
/** pen の版（mod のコードを変えるたびに上げるので、テストに書き写さない）。 */
const penVersion = (JSON.parse(readFileSync(join(penModDir, 'package.json'), 'utf-8')) as { version: string }).version;

interface FakeFetchResponse {
    ok: boolean;
    headers: { get(name: string): string | null };
    json(): Promise<unknown>;
    text(): Promise<string>;
    arrayBuffer(): Promise<ArrayBuffer>;
}

/** input をそのまま絶対 fs パスとして扱う FetchLike（テスト専用。FetchLike は Promise を返す契約）。 */
async function fsFetch(input: string): Promise<FakeFetchResponse> {
    let bytes: Buffer;
    try {
        bytes = readFileSync(input);
    } catch {
        return {
            ok: false,
            headers: { get: () => null },
            json: async () => null,
            text: async () => '',
            arrayBuffer: async () => new ArrayBuffer(0),
        };
    }
    return {
        ok: true,
        headers: { get: () => null },
        json: async () => JSON.parse(bytes.toString('utf-8')),
        text: async () => bytes.toString('utf-8'),
        arrayBuffer: async () => Uint8Array.from(bytes).buffer,
    };
}

describe('build → loader 結合テスト（実ビルド × 実hash照合）', () => {
    let publicDir: string;
    let distDir: string;
    let workerFilePath: string;
    let manifestFilePath: string;
    let manifest: Record<string, unknown>;
    let lockEntry: Record<string, unknown>;
    const modId = 'pen';
    const version = penVersion;

    beforeAll(async () => {
        publicDir = mkdtempSync(join(tmpdir(), 'ubichill-mod-public-'));
        distDir = mkdtempSync(join(tmpdir(), 'ubichill-mod-dist-'));
        await buildMod(penModDir, {
            distDir: join(distDir, modId),
            publicDir: join(publicDir, modId),
        });

        const manifestPath = join(publicDir, modId, `v${version}`, 'manifest.json');
        manifest = JSON.parse(readFileSync(manifestPath, 'utf-8'));
        manifestFilePath = manifestPath;
        lockEntry = JSON.parse(readFileSync(join(publicDir, modId, `v${version}`, 'lock.json'), 'utf-8')) as Record<
            string,
            unknown
        >;
        const lockComps = lockEntry.components as Record<string, { workerUrl: string }>;
        const relWorkerUrl = lockComps['pen:canvas'].workerUrl.replace(/^\.\//, '');
        workerFilePath = join(publicDir, modId, `v${version}`, relWorkerUrl);
    });

    afterAll(() => {
        rmSync(publicDir, { recursive: true, force: true });
        rmSync(distDir, { recursive: true, force: true });
    });

    afterEach(() => resetAcquireCaches());

    it('manifest に pen:pen の dataFields（color, strokeWidth）が出力される', () => {
        const comp = (manifest.components as Record<string, Record<string, unknown>>)['pen:pen'];
        expect(comp, 'pen:pen が manifest に存在しない').toBeDefined();
        const fields = comp.dataFields as Record<string, Record<string, unknown>>;
        expect(fields.color.type).toBe('color');
        expect(fields.color.default).toBe('#1a1a1a');
        expect(fields.strokeWidth.type).toBe('number');
        expect(fields.strokeWidth.default).toBe(4);
    });

    it('mod・Component・プレハブの見た目の画像を manifest に載せ、配布した画像の hash で固定する', () => {
        const integrity = manifest.assetIntegrity as Record<string, string>;
        const components = manifest.components as Record<string, { thumbnail?: string }>;
        const prefabs = manifest.prefabs as Record<string, { thumbnail?: string }>;
        const paths = [
            manifest.thumbnail as string,
            components['pen:pen'].thumbnail,
            components['pen:tray'].thumbnail,
            components['pen:canvas'].thumbnail,
            prefabs['pen-set'].thumbnail,
            prefabs['pen-tray'].thumbnail,
        ];
        for (const path of paths) {
            expect(path, '見た目の画像の参照が無い').toMatch(/^previews\/.+\.svg$/);
            const bytes = readFileSync(join(publicDir, modId, `v${version}`, path as string));
            expect(integrity[path as string]).toBe(`sha256-${createHash('sha256').update(bytes).digest('base64')}`);
        }
    });

    it('package.json の ubichill.description を manifest の説明に載せる', () => {
        const pkg = JSON.parse(readFileSync(join(penModDir, 'package.json'), 'utf-8'));
        expect(pkg.ubichill.description).toBeTruthy();
        expect(manifest.description).toBe(pkg.ubichill.description);
    });

    it('manifest に pen:canvas の canvasTargets が出力される', () => {
        const comp = (manifest.components as Record<string, Record<string, unknown>>)['pen:canvas'];
        expect(comp.canvasTargets).toEqual(['drawing']);
    });

    it('manifest に全コンポーネントが列挙され、Worker を持つ 3 つだけが lock に載る', () => {
        const comps = manifest.components as Record<string, unknown>;
        expect(Object.keys(comps).sort()).toEqual(['pen:canvas', 'pen:pen', 'pen:stroke', 'pen:tray']);
        expect(Object.keys(lockEntry.components as Record<string, unknown>).sort()).toEqual([
            'pen:canvas',
            'pen:pen',
            'pen:tray',
        ]);
    });

    it('data-only の pen:stroke は workerUrl・capabilities を持たず、バンドルも出力しない', () => {
        const stroke = (manifest.components as Record<string, Record<string, unknown>>)['pen:stroke'];
        expect(stroke.dataOnly).toBe(true);
        expect(stroke).not.toHaveProperty('workerUrl');
        expect(stroke).not.toHaveProperty('capabilities');
        expect(existsSync(join(publicDir, modId, `v${version}`, 'stroke'))).toBe(false);
    });

    it('Host は pen:stroke を data-only として扱う（Worker を探して not-found にしない）', async () => {
        const lock = await buildWorldLock([modId], createHttpLockEntryGetter(publicDir, fsFetch));
        const result = await acquireMod('pen:stroke', { baseUrl: publicDir, lock, fetchImpl: fsFetch, ...unsignedDev });
        expect(result).toBe('data-only');
    });

    it('宣言していない型は undeclared（宣言のある data-only と取り違えない）', async () => {
        const lock = await buildWorldLock([modId], createHttpLockEntryGetter(publicDir, fsFetch));
        const result = await acquireMod('pen:undeclared', {
            baseUrl: publicDir,
            lock,
            fetchImpl: fsFetch,
            ...unsignedDev,
        });
        expect(result).toBe('undeclared');
    });

    it('lock.json の各コンポーネント integrity が実 worker ファイルと一致する', () => {
        const lockComps = lockEntry.components as Record<string, { workerUrl: string; integrity: string }>;
        for (const [, comp] of Object.entries(lockComps)) {
            const path = join(publicDir, modId, `v${version}`, comp.workerUrl.replace(/^\.\//, ''));
            const bytes = readFileSync(path, 'utf-8');
            const hash = `sha256-${createHash('sha256').update(bytes).digest('base64')}`;
            expect(comp.integrity).toBe(hash);
        }
    });

    it('実ビルドの manifestIntegrity が実 manifest ファイルと一致する', () => {
        const bytes = readFileSync(manifestFilePath, 'utf-8');
        const hash = `sha256-${createHash('sha256').update(bytes).digest('base64')}`;
        expect(lockEntry.manifestIntegrity).toBe(hash);
    });

    it('実ビルド成果物は無改変なら verified、capabilities は lock 天井と一致する', async () => {
        const lock = await buildWorldLock([modId], createHttpLockEntryGetter(publicDir, fsFetch));
        const result = await acquireMod('pen:canvas', {
            baseUrl: publicDir,
            lock,
            fetchImpl: fsFetch,
            ...unsignedDev,
        });

        expect(typeof result === 'object' && 'workerCode' in result).toBe(true);
        if (typeof result === 'object' && 'workerCode' in result) {
            expect(result.workerCode.length).toBeGreaterThan(0);
            expect(result.capabilities).toEqual(lock.mods.pen.components['pen:canvas'].capabilities);
        }
    });

    it('worker バイト列を1バイト改竄すると外部 provenance では integrity-mismatch で拒否される', async () => {
        const lock = await buildWorldLock([modId], createHttpLockEntryGetter(publicDir, fsFetch));
        const original = readFileSync(workerFilePath);
        writeFileSync(workerFilePath, Buffer.concat([original, Buffer.from(' ')]));
        try {
            const result = await acquireMod('pen:canvas', {
                baseUrl: publicDir,
                lock,
                fetchImpl: fsFetch,
                ...unsignedDev,
            });
            expect(result).toEqual({ rejected: 'integrity-mismatch' });
        } finally {
            writeFileSync(workerFilePath, original);
        }
    });

    it('manifest.json を改竄すると外部 provenance では manifest-mismatch で拒否される', async () => {
        const lock = await buildWorldLock([modId], createHttpLockEntryGetter(publicDir, fsFetch));
        const original = readFileSync(manifestFilePath);
        writeFileSync(manifestFilePath, Buffer.concat([original, Buffer.from(' ')]));
        try {
            const result = await acquireMod('pen:canvas', {
                baseUrl: publicDir,
                lock,
                fetchImpl: fsFetch,
                ...unsignedDev,
            });
            expect(result).toEqual({ rejected: 'manifest-mismatch' });
        } finally {
            writeFileSync(manifestFilePath, original);
        }
    });

    it('本体のワールドでも同じ改竄は拒否する（置き場所で緩めない）', async () => {
        const lock = await buildWorldLock([modId], createHttpLockEntryGetter(publicDir, fsFetch));
        const original = readFileSync(workerFilePath);
        writeFileSync(workerFilePath, Buffer.concat([original, Buffer.from(' ')]));
        try {
            const result = await acquireMod('pen:canvas', {
                baseUrl: publicDir,
                lock,
                fetchImpl: fsFetch,
                ...unsignedDev,
            });
            expect(result).toEqual({ rejected: 'integrity-mismatch' });
        } finally {
            writeFileSync(workerFilePath, original);
        }
    });

    describe('作者署名（build → publish → verify → Host の読み込み）', () => {
        const AUTHOR = 'alice@example.com';
        const sigPath = () => join(publicDir, modId, `v${version}`, 'lock.sig.json');
        const rebuild = () => buildMod(penModDir, { distDir: join(distDir, modId), publicDir: join(publicDir, modId) });

        async function publishBuilt() {
            const key = await importSigningKey(await generateSigningKeyPkcs8());
            await publishMods(
                {
                    fs: {
                        readText: (path) => (existsSync(path) ? readFileSync(path, 'utf-8') : undefined),
                        writeText: (path, text) => writeFileSync(path, text, 'utf-8'),
                        listDirs: listDirsOnDisk,
                    },
                    key,
                    crypto: webWorldCrypto,
                    log: silentLogger,
                },
                { modsDir: publicDir, credential: { account: AUTHOR } },
            );
            const verifySignature = (entry: ModLockEntry, signature: unknown) =>
                verifyModSignature(entry, signature, webWorldCrypto, async (author, publicKey) =>
                    author === AUTHOR && publicKey === key.publicKey
                        ? { status: 'confirmed' }
                        : { status: 'unconfirmed' },
                );
            return { verifySignature };
        }

        afterEach(() => rmSync(sigPath(), { force: true }));

        it('署名した実ビルドは verify に合格し、本番の Host（未署名を許さない）で作者付きで読み込める', async () => {
            const { verifySignature } = await publishBuilt();
            expect(verifyAllModLocks(publicDir)).toEqual([]);
            expect(await verifyAllModSignatures(publicDir, true)).toEqual([]);

            const lock = await buildWorldLock([modId], createHttpLockEntryGetter(publicDir, fsFetch));
            const result = await acquireMod('pen:canvas', {
                baseUrl: publicDir,
                lock,
                fetchImpl: fsFetch,
                verifySignature,
            });
            expect(result).toMatchObject({ id: 'pen:canvas', author: AUTHOR });
        });

        it('署名していない実ビルドは、本番の Host では実行されない', async () => {
            const lock = await buildWorldLock([modId], createHttpLockEntryGetter(publicDir, fsFetch));
            const result = await acquireMod('pen:canvas', {
                baseUrl: publicDir,
                lock,
                fetchImpl: fsFetch,
                verifySignature: async () => ({ status: 'rejected', reason: 'author-unconfirmed' }),
            });
            expect(result).toEqual({ rejected: 'signature-missing' });
            expect(await verifyAllModSignatures(publicDir, true)).toHaveLength(1);
        });

        it('同じ内容の再ビルドでは署名が残る（CI で署名してからイメージ内で再ビルドしても有効）', async () => {
            await publishBuilt();
            const before = readFileSync(sigPath(), 'utf-8');
            await rebuild();
            expect(readFileSync(sigPath(), 'utf-8')).toBe(before);
            expect(await verifyAllModSignatures(publicDir, true)).toEqual([]);
        });

        it('内容が変わる再ビルドでは、以前の内容に付けた署名を消す', async () => {
            await publishBuilt();
            const lockPath = join(publicDir, modId, `v${version}`, 'lock.json');
            const current = readFileSync(lockPath, 'utf-8');
            // 「以前のビルドは別の内容だった」状態を作る
            writeFileSync(lockPath, current.replace(/"version": "[^"]+"/, '"version": "0.0.0-old"'));
            await rebuild();
            expect(readFileSync(lockPath, 'utf-8')).toBe(current);
            expect(existsSync(sigPath())).toBe(false);
        });
    });
});

describe('リモート registry からのバージョン履歴マージ（CI クリーンチェックアウト対策）', () => {
    let publicDir: string;
    let distDir: string;

    beforeEach(() => {
        publicDir = mkdtempSync(join(tmpdir(), 'ubichill-mod-public-'));
        distDir = mkdtempSync(join(tmpdir(), 'ubichill-mod-dist-'));
    });

    afterEach(() => {
        rmSync(publicDir, { recursive: true, force: true });
        rmSync(distDir, { recursive: true, force: true });
    });

    /** `${url}/index.json` にだけ固定レスポンスを返すフェイク fetch。それ以外は 404。 */
    function fakeRegistryFetch(remoteIndex: unknown): typeof fetch {
        return (async (input: string | URL) => {
            const url = String(input);
            if (url.endsWith('/index.json')) {
                return {
                    ok: true,
                    json: async () => remoteIndex,
                } as Response;
            }
            return { ok: false, json: async () => null } as Response;
        }) as typeof fetch;
    }

    it('registryUrl の index.json にある versions 履歴を、今回ビルド分とマージする', async () => {
        const remoteIndex = [
            {
                id: 'pen',
                name: 'pen',
                version: '1.9.0',
                components: ['pen:pen'],
                versions: [
                    { version: '1.9.0', components: ['pen:pen'] },
                    { version: '1.8.0', components: ['pen:pen'] },
                ],
            },
        ];
        const entry = await buildMod(penModDir, {
            distDir: join(distDir, 'pen'),
            publicDir: join(publicDir, 'pen'),
            registryUrl: 'https://example.com/registry',
            fetchImpl: fakeRegistryFetch(remoteIndex),
        });

        const versionNumbers = entry.versions.map((v) => v.version);
        // リモート履歴 (1.9.0 / 1.8.0) + 今回ビルドした現行版が新しい順で揃う
        expect(versionNumbers).toEqual([penVersion, '1.9.0', '1.8.0']);
    });

    it('public 側（公開済みの版を戻した Host の mods）にある履歴も引き継ぐ。dist が空でも以前の版を失わない', async () => {
        mkdirSync(join(publicDir, 'pen'), { recursive: true });
        writeFileSync(
            join(publicDir, 'pen', 'index.json'),
            JSON.stringify([
                {
                    id: 'pen',
                    name: 'pen',
                    version: '1.9.0',
                    components: [],
                    versions: [{ version: '1.9.0', components: [] }],
                },
            ]),
        );
        const entry = await buildMod(penModDir, { distDir: join(distDir, 'pen'), publicDir: join(publicDir, 'pen') });
        expect(entry.versions.map((v) => v.version)).toEqual([penVersion, '1.9.0']);
        const written = JSON.parse(readFileSync(join(distDir, 'pen', 'index.json'), 'utf-8'));
        expect(written[0].versions.map((v: { version: string }) => v.version)).toEqual([penVersion, '1.9.0']);
    });

    it('履歴はプレリリースを含んでも SemVer の新しい順に並ぶ（入力の順のままにしない）', async () => {
        const remoteIndex = [
            {
                id: 'pen',
                name: 'pen',
                version: '1.0.0',
                components: [],
                versions: ['1.0.0-beta.1', '0.9.0', '1.0.0', '1.0.0-beta.11', '1.0.0-beta.2', '1.10.0'].map(
                    (version) => ({ version, components: [] }),
                ),
            },
        ];
        const entry = await buildMod(penModDir, {
            distDir: join(distDir, 'pen'),
            publicDir: join(publicDir, 'pen'),
            registryUrl: 'https://example.com/registry',
            fetchImpl: fakeRegistryFetch(remoteIndex),
        });
        expect(entry.versions.map((v) => v.version)).toEqual([
            penVersion,
            '1.10.0',
            '1.0.0',
            '1.0.0-beta.11',
            '1.0.0-beta.2',
            '1.0.0-beta.1',
            '0.9.0',
        ]);
    });

    it('package.json の version が x.y.z でなければ、何も書き出さずにビルドを止める', async () => {
        const modDir = mkdtempSync(join(tmpdir(), 'ubichill-mod-bad-version-'));
        try {
            writeFileSync(
                join(modDir, 'package.json'),
                JSON.stringify({ name: 'escape', version: '../../../escaped' }),
            );
            const out = join(distDir, 'a', 'b');
            await expect(buildMod(modDir, { distDir: out })).rejects.toThrow('version');
            // `v../../../escaped` は <out>/v.. → <out> → <out>/.. で、出力先の 1 つ上に書き出していた
            expect(existsSync(join(distDir, 'a', 'escaped'))).toBe(false);
            expect(existsSync(out)).toBe(false);
        } finally {
            rmSync(modDir, { recursive: true, force: true });
        }
    });

    it('registryUrl への fetch が失敗しても（オフライン/404）ビルドは成功する', async () => {
        const failingFetch: typeof fetch = async () => {
            throw new Error('network down');
        };
        const entry = await buildMod(penModDir, {
            distDir: join(distDir, 'pen'),
            publicDir: join(publicDir, 'pen'),
            registryUrl: 'https://example.com/registry',
            fetchImpl: failingFetch,
        });

        expect(entry.versions.map((v) => v.version)).toEqual([penVersion]);
    });

    it('registryUrl 未指定なら fetch を一切呼ばず、ローカル履歴のみでビルドする', async () => {
        let called = false;
        const spyFetch: typeof fetch = (async () => {
            called = true;
            return { ok: false, json: async () => null } as Response;
        }) as typeof fetch;

        const entry = await buildMod(penModDir, {
            distDir: join(distDir, 'pen'),
            publicDir: join(publicDir, 'pen'),
            fetchImpl: spyFetch,
        });

        expect(called).toBe(false);
        expect(entry.versions.map((v) => v.version)).toEqual([penVersion]);
    });
});

describe('dataOnlyManifestEntry', () => {
    it('dataOnly: true だけを data-only にし、workerUrl・capabilities は落とす（コードを実行しないので権限を持たせない）', () => {
        expect(
            dataOnlyManifestEntry({
                dataOnly: true,
                description: 'x',
                capabilities: ['net:fetch'],
                workerUrl: './evil.js',
            }),
        ).toEqual({ dataOnly: true, description: 'x' });
    });

    it('dataOnly が true 以外（省略・false・文字列の "true"）や config 無しは null', () => {
        expect(dataOnlyManifestEntry(null)).toBeNull();
        expect(dataOnlyManifestEntry({})).toBeNull();
        expect(dataOnlyManifestEntry({ dataOnly: false })).toBeNull();
        expect(dataOnlyManifestEntry({ dataOnly: 'true' })).toBeNull();
    });
});

describe('dataOnlyEntryFromSource', () => {
    const source = (config: string) =>
        `import type { ComponentConfig } from 'ubichill';\n\nexport const config: ComponentConfig = ${config};\n`;

    it('リテラルで書いた dataOnly: true は data-only（pen の stroke.worker.ts と同じ形）', () => {
        expect(
            dataOnlyEntryFromSource('m:stroke', source("{\n    dataOnly: true,\n    description: '線',\n}")),
        ).toEqual({ dataOnly: true, description: '線' });
    });

    it('dataOnly を書いているのに config を読めなければ、Worker として bundle せずビルドを止める', () => {
        const unreadable = [
            '{ dataOnly: true, description: `線` }',
            '{ ...base, dataOnly: true }',
            '{ dataOnly: DATA_ONLY }',
            '{ dataOnly: !0 }',
            'makeConfig({ dataOnly: true })',
        ];
        for (const config of unreadable) {
            expect(() => dataOnlyEntryFromSource('m:stroke', source(config)), config).toThrow(
                /\[m:stroke\] dataOnly を書いていますが、export const config をリテラルとして読めません/,
            );
        }
    });

    it('dataOnly を書いていなければ、config を読めなくてもビルドは止めず、宣言を取り込めないことを警告する', () => {
        const unreadable = [
            '{ description: `x` }',
            "{ capabilities: ['network:fetch'], watchScope: 'world', description: `説明` }",
            '{ ...base, capabilities: [] }',
            '{ capabilities: CAPS }',
        ];
        for (const config of unreadable) {
            const { logger, entries } = recordingLogger();
            expect(dataOnlyEntryFromSource('m:x', source(config), logger), config).toBeNull();
            expect(entries, config).toEqual([
                expect.objectContaining({
                    level: 'warn',
                    message: expect.stringContaining('[m:x] config を静的に読めなかったので宣言を取り込めません'),
                }),
            ]);
        }
    });

    it('config を書いていない・読める config なら警告しない', () => {
        const { logger, entries } = recordingLogger();
        expect(dataOnlyEntryFromSource('m:x', 'export const foo = 1;', logger)).toBeNull();
        expect(dataOnlyEntryFromSource('m:x', source("{ capabilities: ['ui:render'] }"), logger)).toBeNull();
        expect(entries).toEqual([]);
    });

    it('文字列のエスケープは JS と同じ意味に読む', () => {
        const config = String.raw`{ dataOnly: true, 'k\'ey': "\"", description: 'a\nb\tc\rd\'e\\f\/g\-h\`i\bj\fk\vl' }`;
        expect(dataOnlyEntryFromSource('m:x', source(config))).toEqual({
            dataOnly: true,
            "k'ey": '"',
            description: "a\nb\tc\rd'e\\f/g-h`i\bj\fk\vl",
        });
    });

    it('読み替えられないエスケープ（\\x・\\u・数字・行の継続）は誤訳せず、config を読めないものとして扱う', () => {
        const escapes = [
            String.raw`\x41`,
            String.raw`\u0041`,
            String.raw`\u{1F600}`,
            String.raw`\0`,
            String.raw`\1`,
            '\\\n',
        ];
        for (const sequence of escapes) {
            const dataOnly = `{ dataOnly: true, description: 'a${sequence}b' }`;
            expect(() => dataOnlyEntryFromSource('m:stroke', source(dataOnly)), dataOnly).toThrow(
                /dataOnly を書いていますが、export const config をリテラルとして読めません/,
            );
            const { logger, entries } = recordingLogger();
            expect(dataOnlyEntryFromSource('m:x', source(`{ description: 'a${sequence}b' }`), logger)).toBeNull();
            expect(entries.map((e) => e.level)).toEqual(['warn']);
        }
    });

    it('読める config で dataOnly が true 以外なら Worker のまま', () => {
        expect(dataOnlyEntryFromSource('m:x', source('{ dataOnly: false }'))).toBeNull();
        expect(dataOnlyEntryFromSource('m:x', source("{ dataOnly: 'true' }"))).toBeNull();
    });

    it('似た名前（dataOnlyX・isDataOnly）は dataOnly と見なさない', () => {
        expect(dataOnlyEntryFromSource('m:x', source('{ description: dataOnlyX }'))).toBeNull();
        expect(dataOnlyEntryFromSource('m:x', `${source('makeConfig()')}const isDataOnly = 1;`)).toBeNull();
    });
});

describe('retiredComponentRefs', () => {
    it('無くなった core:media を指す参照フィールドを挙げる（単体・配列とも）。ほかの型を指す参照は挙げない', () => {
        const config = {
            mediaTargets: ['main'],
            dataFields: {
                screen: { type: 'entityRef', component: 'core:media' },
                walls: { type: 'entityRefArray', component: 'core:media' },
                playlist: { type: 'entityRef', component: 'vp:playlist' },
                image: { type: 'entityRef', component: 'core:image' },
            },
        };
        expect(retiredComponentRefs(config)).toEqual(['screen', 'walls']);
    });

    it('config が無い・形が崩れていても投げない', () => {
        expect(retiredComponentRefs(null)).toEqual([]);
        expect(retiredComponentRefs({ dataFields: null })).toEqual([]);
        expect(retiredComponentRefs({ dataFields: 'screen' })).toEqual([]);
        expect(retiredComponentRefs({ dataFields: { screen: null, x: 1, y: { component: 5 } } })).toEqual([]);
    });
});

describe('componentCategoryProblem', () => {
    it('種類を書かない・見た目・スクリプト・データなら通す', () => {
        expect(componentCategoryProblem('m:x', null)).toBeNull();
        expect(componentCategoryProblem('m:x', {})).toBeNull();
        for (const category of ['visual', 'script', 'data']) {
            expect(componentCategoryProblem('m:x', { category })).toBeNull();
        }
    });

    it('知らない種類・大文字・空・文字列でない値は、型の名前と書いた値を出して止める', () => {
        for (const category of ['Visual', 'sound', '', null, ['data']]) {
            const problem = componentCategoryProblem('m:x', { category });
            expect(problem).toContain('[m:x]');
            expect(problem).toContain(JSON.stringify(category));
        }
    });
});

describe('readModDescription', () => {
    it('書いていなければ説明なし、空白だけでも説明なし', () => {
        expect(readModDescription(undefined)).toBeUndefined();
        expect(readModDescription('  \n ')).toBeUndefined();
    });

    it('前後の空白を落とし、途中の改行は残す', () => {
        expect(readModDescription('  一行目\n二行目  ')).toBe('一行目\n二行目');
    });

    it('上限は UTF-16 の長さではなく文字数で数える（絵文字 1 つは 1 文字）', () => {
        expect(readModDescription('😀'.repeat(MOD_DESCRIPTION_MAX_LENGTH))).toHaveLength(
            MOD_DESCRIPTION_MAX_LENGTH * 2,
        );
        expect(() => readModDescription('😀'.repeat(MOD_DESCRIPTION_MAX_LENGTH + 1))).toThrow(
            `${MOD_DESCRIPTION_MAX_LENGTH + 1} 文字`,
        );
    });

    it('文字列でなければビルドを止める（null や配列を黙って捨てない）', () => {
        for (const value of [null, 1, ['説明'], { ja: '説明' }]) {
            expect(() => readModDescription(value)).toThrow('文字列');
        }
    });
});

describe('readModVersion', () => {
    it.each(['1.0.0', '0.0.0', '10.20.30'])('%s は版として読む', (version) => {
        expect(readModVersion(version)).toBe(version);
    });

    it.each([
        ['プレリリース', '1.0.0-beta.1'],
        ['ビルドメタデータ', '1.0.0+build.1'],
        ['2 つだけ', '1.0'],
        ['4 つ', '1.0.0.0'],
        ['v 付き', 'v1.0.0'],
        ['前後の空白', ' 1.0.0 '],
        ['末尾の改行', '1.0.0\n'],
        ['親のディレクトリ', '../../1.0.0'],
        ['パスの区切り', '1.0.0/../../x'],
        ['Windows のパス', '1.0.0\\..\\x'],
        ['空', ''],
        ['数値', 1],
        ['無い', undefined],
        ['null', null],
    ])('%s（%j）はビルドを止める', (_label, version) => {
        expect(() => readModVersion(version)).toThrow('version');
    });
});
