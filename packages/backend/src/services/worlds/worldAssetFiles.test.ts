import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
    createWorldAssetFiles,
    declaredAssetIntegrity,
    matchesAssetVersion,
    RETAINED_ASSETS_CACHE_MAX,
    RETAINED_ASSETS_TTL_MS,
    WORLD_ASSET_DIGEST_CACHE_MAX,
    type WorldAssetFileStat,
    type WorldAssetHost,
} from './worldAssetFiles';

const ROOT = path.resolve('/srv/worlds/home.assets');
const sri = (c: string) => `sha256-${c.repeat(43)}=`;
/** ドライブのハッシュ（base64url）と、同じ中身の SRI */
const DRIVE_HASH = `${'a'.repeat(41)}-_`;
const DRIVE_SRI = `sha256-${'a'.repeat(41)}+/=`;
const OLD_HASH = 'o'.repeat(43);

const repositoryHost = (assets: Record<string, string>): WorldAssetHost => ({
    kind: 'repository',
    definition: { metadata: { name: 'home' }, spec: { assets } },
    assetsDir: '/srv/worlds/home.assets',
});
const hostedHost = (assets: Record<string, string>, worldId = 'w1'): WorldAssetHost => ({
    kind: 'hosted',
    worldId,
    definition: { spec: { assets } },
});

/** ファイルは `ROOT からのパス → { 中身のハッシュ, 大きさ, 更新時刻 }`。digest を呼んだ回数を数える */
function setup(options: {
    host?: WorldAssetHost;
    /** 名前ごとのワールド（host より優先） */
    hosts?: Record<string, WorldAssetHost>;
    files?: Record<string, { integrity: string } & WorldAssetFileStat>;
    retained?: unknown[];
}) {
    const files = new Map(Object.entries(options.files ?? {}).map(([p, f]) => [path.join(ROOT, p), f]));
    const state = {
        located: [] as string[],
        digests: [] as string[],
        retained: 0,
        reports: [] as string[],
        failDigest: false,
        failRetained: false,
        now: 0,
    };
    const assetFiles = createWorldAssetFiles({
        locate: async (handle, name) => {
            state.located.push(`${handle}/${name}`);
            if (handle !== 'alice') return undefined;
            return options.hosts ? options.hosts[name] : name === 'home' ? options.host : undefined;
        },
        retainedDefinitions: async () => {
            state.retained += 1;
            if (state.failRetained) throw new Error('DB に届きません');
            return options.retained ?? [];
        },
        stat: async (filePath) => {
            const file = files.get(filePath);
            return file && { size: file.size, mtimeMs: file.mtimeMs };
        },
        digest: async (filePath) => {
            state.digests.push(filePath);
            const file = files.get(filePath);
            if (state.failDigest || !file) throw new Error('ENOENT');
            return file.integrity;
        },
        report: (message) => state.reports.push(message),
        now: () => state.now,
    });
    return { assetFiles, files, state };
}

describe('ワールドに含めた素材を配るか（パスと名前）', () => {
    it.each([
        ['../secret.png'],
        ['a/../b.png'],
        ['./bg.png'],
        ['a//b.png'],
        ['/etc/x.png'],
        ['bg.exe'],
        ['bg.PNG'],
        ['bg'],
        ['a\\b.png'],
        ['%2e%2e/x.png'],
        ['bg.png?x=1'],
        [''],
    ])('素材として書けないパス %j は、ワールドを探さずに断る', async (assetPath) => {
        const { assetFiles, state } = setup({ host: repositoryHost({}) });
        expect(await assetFiles.find('alice', 'home', assetPath)).toBeUndefined();
        expect(state.located).toEqual([]);
    });

    it('ワールドの名前として書けない名前（大文字・ドット）も探さない', async () => {
        const { assetFiles, state } = setup({ host: repositoryHost({}) });
        expect(await assetFiles.find('alice', 'Home', 'bg.png')).toBeUndefined();
        expect(await assetFiles.find('alice', 'home.v2', 'bg.png')).toBeUndefined();
        expect(state.located).toEqual([]);
    });

    it('配っていないワールド（無い・ほかの作者）は断る', async () => {
        const { assetFiles } = setup({ host: repositoryHost({ 'bg.png': sri('b') }) });
        expect(await assetFiles.find('bob', 'home', 'bg.png')).toBeUndefined();
        expect(await assetFiles.find('alice', 'other', 'bg.png')).toBeUndefined();
    });
});

describe('リポジトリのワールドの素材', () => {
    const file = (integrity: string, mtimeMs = 1000, size = 10) => ({ integrity, size, mtimeMs });

    it('spec.assets に書いたパスで中身のハッシュが合えば、置き場所の中のファイルを形式とハッシュ付きで返す', async () => {
        const { assetFiles } = setup({
            host: repositoryHost({ 'bg.png': sri('b'), 'deco/lantern.svg': sri('l') }),
            files: { 'bg.png': file(sri('b')), 'deco/lantern.svg': file(sri('l')) },
        });
        expect(await assetFiles.find('alice', 'home', 'deco/lantern.svg')).toEqual({
            kind: 'file',
            root: ROOT,
            path: 'deco/lantern.svg',
            contentType: 'image/svg+xml',
            integrity: sri('l'),
        });
        expect(await assetFiles.find('alice', 'home', 'bg.png')).toMatchObject({ contentType: 'image/png' });
    });

    it('置いてあっても spec.assets に無いファイルは配らない（読みもしない）', async () => {
        const { assetFiles, state } = setup({
            host: repositoryHost({ 'bg.png': sri('b') }),
            files: { 'draft.png': file(sri('d')) },
        });
        expect(await assetFiles.find('alice', 'home', 'draft.png')).toBeUndefined();
        expect(state.digests).toEqual([]);
        expect(state.reports).toEqual([]);
    });

    it('中身が定義と合わなければ配らずログに出す。同じ食い違いは何度要求されても読み直さず、1 回だけ出す', async () => {
        const { assetFiles, state } = setup({
            host: repositoryHost({ 'bg.png': sri('b') }),
            files: { 'bg.png': file(sri('x')) },
        });
        expect(await assetFiles.find('alice', 'home', 'bg.png')).toBeUndefined();
        expect(await assetFiles.find('alice', 'home', 'bg.png')).toBeUndefined();
        expect(state.digests).toHaveLength(1);
        expect(state.reports).toHaveLength(1);
        expect(state.reports[0]).toContain(path.join(ROOT, 'bg.png'));
        expect(state.reports[0]).toContain(sri('x'));
    });

    it('ファイルを直す（大きさか更新時刻が変わる）と読み直し、合えば配る', async () => {
        const { assetFiles, files, state } = setup({
            host: repositoryHost({ 'bg.png': sri('b') }),
            files: { 'bg.png': file(sri('x'), 1000) },
        });
        expect(await assetFiles.find('alice', 'home', 'bg.png')).toBeUndefined();
        files.set(path.join(ROOT, 'bg.png'), file(sri('b'), 2000));
        expect(await assetFiles.find('alice', 'home', 'bg.png')).toMatchObject({ kind: 'file', integrity: sri('b') });
        expect(await assetFiles.find('alice', 'home', 'bg.png')).toMatchObject({ kind: 'file' });
        expect(state.digests).toHaveLength(2);
    });

    it('ファイルはそのままで定義のハッシュだけ変わった（新しい版）ら、覚えたハッシュで照らし直して断る', async () => {
        const assets = { 'bg.png': sri('b') };
        const { assetFiles, state } = setup({ host: repositoryHost(assets), files: { 'bg.png': file(sri('b')) } });
        expect(await assetFiles.find('alice', 'home', 'bg.png')).toMatchObject({ kind: 'file' });
        // 同じファイルのまま、定義だけ新しい版にした
        assets['bg.png'] = sri('n');
        expect(await assetFiles.find('alice', 'home', 'bg.png')).toBeUndefined();
        expect(state.digests).toHaveLength(1);
        expect(state.reports).toHaveLength(1);
    });

    it('同時の要求は 1 回の読み込みにまとめる', async () => {
        const { assetFiles, state } = setup({
            host: repositoryHost({ 'bg.png': sri('b') }),
            files: { 'bg.png': file(sri('b')) },
        });
        const results = await Promise.all(Array.from({ length: 5 }, () => assetFiles.find('alice', 'home', 'bg.png')));
        expect(results.every((r) => r?.kind === 'file')).toBe(true);
        expect(state.digests).toHaveLength(1);
    });

    it('定義にあるのにファイルが無ければ配らずログに出す（1 回だけ）', async () => {
        const { assetFiles, state } = setup({ host: repositoryHost({ 'bg.png': sri('b') }) });
        expect(await assetFiles.find('alice', 'home', 'bg.png')).toBeUndefined();
        expect(await assetFiles.find('alice', 'home', 'bg.png')).toBeUndefined();
        expect(state.reports).toHaveLength(1);
        expect(state.digests).toEqual([]);
    });

    it('読めなかった（読む途中で消えた）ハッシュは覚えず、次の要求で読み直す', async () => {
        const { assetFiles, state } = setup({
            host: repositoryHost({ 'bg.png': sri('b') }),
            files: { 'bg.png': file(sri('b')) },
        });
        state.failDigest = true;
        expect(await assetFiles.find('alice', 'home', 'bg.png')).toBeUndefined();
        state.failDigest = false;
        expect(await assetFiles.find('alice', 'home', 'bg.png')).toMatchObject({ kind: 'file' });
        expect(state.digests).toHaveLength(2);
        expect(state.reports).toEqual([]);
    });

    it('覚えるハッシュの数には上限があり、あふれた古いものは読み直す', async () => {
        const count = WORLD_ASSET_DIGEST_CACHE_MAX + 1;
        const names = Array.from({ length: count }, (_, i) => `f${i}.png`);
        const { assetFiles, state } = setup({
            host: repositoryHost(Object.fromEntries(names.map((n) => [n, sri('b')]))),
            files: Object.fromEntries(names.map((n) => [n, file(sri('b'))])),
        });
        for (const name of names) await assetFiles.find('alice', 'home', name);
        await assetFiles.find('alice', 'home', names[count - 1] as string);
        expect(state.digests).toHaveLength(count);
        await assetFiles.find('alice', 'home', 'f0.png');
        expect(state.digests).toHaveLength(count + 1);
    });

    it('spec.assets が壊れた形（配列・null・文字列でない値）なら配らない', async () => {
        for (const definition of [
            { spec: { assets: ['bg.png'] } },
            { spec: { assets: null } },
            { spec: { assets: { 'bg.png': 1 } } },
            { spec: 'x' },
            null,
        ]) {
            const { assetFiles, state } = setup({
                host: { kind: 'repository', definition, assetsDir: ROOT },
                files: { 'bg.png': file(sri('b')) },
            });
            expect(await assetFiles.find('alice', 'home', 'bg.png')).toBeUndefined();
            expect(state.digests).toEqual([]);
        }
    });
});

describe('DB のワールドの素材（ドライブ）', () => {
    const drivePath = `${DRIVE_HASH}.webp`;

    it('配っている定義が書いていて、ハッシュがファイル名と合えば、ドライブの URL へ回す（前の版は引かない）', async () => {
        const { assetFiles, state } = setup({ host: hostedHost({ [drivePath]: DRIVE_SRI }) });
        expect(await assetFiles.find('alice', 'home', drivePath)).toEqual({
            kind: 'drive',
            location: `/api/v1/assets/${DRIVE_HASH}.webp`,
            integrity: DRIVE_SRI,
        });
        expect(state.retained).toBe(0);
    });

    it('動画は拡張子のまま回す', async () => {
        const { assetFiles } = setup({ host: hostedHost({ [`${DRIVE_HASH}.mp4`]: DRIVE_SRI }) });
        expect(await assetFiles.find('alice', 'home', `${DRIVE_HASH}.mp4`)).toEqual({
            kind: 'drive',
            location: `/api/v1/assets/${DRIVE_HASH}.mp4`,
            integrity: DRIVE_SRI,
        });
    });

    it('ハッシュがファイル名と合わない・ドライブのファイル名でないパスは回さない', async () => {
        const { assetFiles } = setup({
            host: hostedHost({ [drivePath]: sri('z'), 'bg.svg': sri('s'), [`${DRIVE_HASH}.png`]: DRIVE_SRI }),
        });
        expect(await assetFiles.find('alice', 'home', drivePath)).toBeUndefined();
        expect(await assetFiles.find('alice', 'home', 'bg.svg')).toBeUndefined();
        expect(await assetFiles.find('alice', 'home', `${DRIVE_HASH}.png`)).toBeUndefined();
    });

    it('今の中身から外した素材も、残っている版が書いていれば回す（前の版で動いている部屋）。どの版にも無ければ断る', async () => {
        const oldPath = `${OLD_HASH}.webp`;
        const { assetFiles, state } = setup({
            host: hostedHost({ [drivePath]: DRIVE_SRI }),
            retained: [{ spec: {} }, { spec: { assets: { [oldPath]: `sha256-${OLD_HASH}=` } } }],
        });
        expect(await assetFiles.find('alice', 'home', oldPath)).toEqual({
            kind: 'drive',
            location: `/api/v1/assets/${OLD_HASH}.webp`,
            integrity: `sha256-${OLD_HASH}=`,
        });
        expect(await assetFiles.find('alice', 'home', `${'q'.repeat(43)}.webp`)).toBeUndefined();
        expect(state.retained).toBe(1);
    });

    it('どの版にも無いパスを何度要求されても、残っている版の定義は少しの間 1 回しか読まない', async () => {
        const { assetFiles, state } = setup({
            host: hostedHost({ [drivePath]: DRIVE_SRI }),
            retained: [{ spec: { assets: { [`${OLD_HASH}.webp`]: `sha256-${OLD_HASH}=` } } }],
        });
        const random = Array.from({ length: 20 }, (_, i) => `${String(i).padStart(2, '0').repeat(21)}x.webp`);
        await Promise.all(random.map((p) => assetFiles.find('alice', 'home', p)));
        expect(await assetFiles.find('alice', 'home', `${OLD_HASH}.webp`)).toMatchObject({ kind: 'drive' });
        expect(state.retained).toBe(1);
        // 時間が過ぎたら読み直す（消した版の素材はもう回さない）
        state.now = RETAINED_ASSETS_TTL_MS;
        await assetFiles.find('alice', 'home', random[0] as string);
        expect(state.retained).toBe(2);
    });

    it('読めなかった版の定義は覚えず、次の要求で読み直す', async () => {
        const { assetFiles, state } = setup({ host: hostedHost({}) });
        state.failRetained = true;
        await expect(assetFiles.find('alice', 'home', `${OLD_HASH}.webp`)).rejects.toThrow('DB に届きません');
        state.failRetained = false;
        expect(await assetFiles.find('alice', 'home', `${OLD_HASH}.webp`)).toBeUndefined();
        expect(state.retained).toBe(2);
    });

    it('覚えるワールドの数には上限があり、あふれた古いものは読み直す', async () => {
        const names = Array.from({ length: RETAINED_ASSETS_CACHE_MAX + 1 }, (_, i) => `w${i}`);
        const { assetFiles, state } = setup({
            hosts: Object.fromEntries(names.map((name) => [name, hostedHost({}, name)])),
        });
        for (const name of names) await assetFiles.find('alice', name, `${OLD_HASH}.webp`);
        expect(state.retained).toBe(names.length);
        await assetFiles.find('alice', names.at(-1) as string, `${OLD_HASH}.webp`);
        expect(state.retained).toBe(names.length);
        await assetFiles.find('alice', 'w0', `${OLD_HASH}.webp`);
        expect(state.retained).toBe(names.length + 1);
    });
});

describe('?v=（中身から作った印）', () => {
    const drivePath = `${DRIVE_HASH}.webp`;
    const file = (integrity: string) => ({ integrity, size: 10, mtimeMs: 1000 });

    it('リポジトリのワールドは、?v= が今のファイルの中身の印のときだけ配る（無ければ確かめない）', async () => {
        const { assetFiles } = setup({
            host: repositoryHost({ 'bg.png': DRIVE_SRI }),
            files: { 'bg.png': file(DRIVE_SRI) },
        });
        const v = DRIVE_HASH.slice(0, 16);
        expect(await assetFiles.find('alice', 'home', 'bg.png', v)).toMatchObject({ kind: 'file' });
        expect(await assetFiles.find('alice', 'home', 'bg.png')).toMatchObject({ kind: 'file' });
        // ローリング更新の途中で、次の版の印の URL が前の版を配る backend に届いた
        expect(await assetFiles.find('alice', 'home', 'bg.png', 'o'.repeat(16))).toBeUndefined();
        expect(await assetFiles.find('alice', 'home', 'bg.png', '')).toBeUndefined();
        expect(await assetFiles.find('alice', 'home', 'bg.png', [v, v])).toBeUndefined();
    });

    it('DB のワールドも、?v= がファイル名のハッシュの印でなければ回さない', async () => {
        const { assetFiles } = setup({ host: hostedHost({ [drivePath]: DRIVE_SRI }) });
        expect(await assetFiles.find('alice', 'home', drivePath, DRIVE_HASH.slice(0, 16))).toMatchObject({
            kind: 'drive',
        });
        expect(await assetFiles.find('alice', 'home', drivePath, 'b'.repeat(16))).toBeUndefined();
    });

    it('印は読む側（assetUrlOf）と同じ規則で作る', () => {
        expect(matchesAssetVersion(undefined, DRIVE_SRI)).toBe(true);
        expect(matchesAssetVersion(DRIVE_HASH.slice(0, 16), DRIVE_SRI)).toBe(true);
        expect(matchesAssetVersion(DRIVE_HASH, DRIVE_SRI)).toBe(false);
        expect(matchesAssetVersion({ v: 'x' }, DRIVE_SRI)).toBe(false);
    });
});

describe('declaredAssetIntegrity', () => {
    it('自分の項目だけを見る（prototype の名前を素材にしない）', () => {
        expect(declaredAssetIntegrity({ spec: { assets: {} } }, 'constructor')).toBeUndefined();
        expect(declaredAssetIntegrity({ spec: { assets: { 'a.png': sri('a') } } }, 'a.png')).toBe(sri('a'));
    });
});
