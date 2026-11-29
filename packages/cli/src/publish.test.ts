import { createHash } from 'node:crypto';
import type { WorldSigningKey } from '@ubichill/shared';
import { silentLogger } from '@ubichill/terminal';
import { describe, expect, it } from 'vitest';
import yaml from 'yaml';
import { assertServerAssets, confirmEnvironment, type PublishDeps, publish, unpublishableReason } from './publish.ts';
import { RegistrationError } from './registerWorks.ts';

const key: WorldSigningKey = { publicKey: 'K'.repeat(43), sign: async () => 'S'.repeat(86) };
const crypto = { sha256Base64: async () => `${'h'.repeat(43)}=`, verifyEd25519: async () => true };
const credential = {
    server: 'https://ubichill.com',
    account: 'youkan@ubichill.com',
    token: 'ubi_t',
    key: 'PKCS8',
    environmentId: 'env-1',
};
const worldYaml = `apiVersion: ubichill.com/v1alpha1
kind: World
metadata:
  name: my-world
  version: 1.0.0
spec:
  displayName: テスト
  thumbnail: https://example.com/thumbnail.png
  capacity: { default: 2, max: 4 }
  initialEntities: []
`;

function fakeDeps(
    files: Record<string, string>,
    handler: (method: string, path: string, body: unknown) => { status: number; body: Record<string, unknown> },
    binaries: Record<string, Uint8Array> = {},
) {
    const requests: Array<{ method: string; path: string; body: unknown }> = [];
    const deps: PublishDeps = {
        fs: {
            readText: (p) => files[p],
            writeText: (p, t) => {
                files[p] = t;
            },
            readBytes: (p) => binaries[p],
            writeBytes: (p, b) => {
                binaries[p] = b;
            },
            mkdir: () => undefined,
        },
        request: async (method, path, body) => {
            requests.push({ method, path, body });
            return handler(method, path, body);
        },
        key,
        crypto,
        parseYaml: (t) => yaml.parse(t) as unknown,
        log: silentLogger,
    };
    return { deps, requests, files, binaries };
}

const sri = (bytes: Uint8Array) => `sha256-${createHash('sha256').update(bytes).digest('base64')}`;
const HILL = new TextEncoder().encode('<svg>hill</svg>');
/** 手元の素材（<名前>.assets/hill.svg）をサムネイルに使うワールド */
const assetWorldYaml = (integrity = sri(HILL)) =>
    worldYaml
        .replace('apiVersion: ubichill.com/v1alpha1', 'apiVersion: ubichill.com/v1alpha2')
        .replace(
            '  thumbnail: https://example.com/thumbnail.png',
            `  thumbnail: asset:hill.svg\n  assets:\n    hill.svg: ${integrity}`,
        );

describe('publish（本体へ）', () => {
    it('手元の組（yaml・lock・作者付きの署名）をそのまま 1 回の PUT で送る（手元に対応を記録しない）', async () => {
        const { deps, requests, files } = fakeDeps({ 'w.yaml': worldYaml }, () => ({
            status: 200,
            body: { id: 'srv-id', url: 'https://ubichill.com/api/v1/authors/youkan/worlds/my-world.yaml' },
        }));
        const url = await publish(deps, { worldPath: 'w.yaml', credential });
        // 共有 URL は /@ID/metadata.name
        expect(url).toBe('https://ubichill.com/@youkan/my-world');
        expect(requests.map((r) => `${r.method} ${r.path}`)).toEqual(['PUT /api/v1/worlds']);
        const body = requests[0]?.body as {
            yaml: string;
            lock: unknown;
            signature: { author: string; subject: string };
        };
        expect(body.yaml).toBe(worldYaml);
        expect(body.lock).toBeNull();
        expect(body.signature).toMatchObject({ author: 'youkan@ubichill.com', subject: 'my-world', kind: 'world' });
        expect(Object.keys(files)).toEqual(['w.yaml']);
    });

    it('本体へ送る署名と外部ホスト向けに書き出す署名は同じ（どこに置いても同じ規則で確かめられる）', async () => {
        const server = fakeDeps({ 'w.yaml': worldYaml }, () => ({
            status: 200,
            body: { id: 'srv-id', url: 'https://ubichill.com/api/v1/authors/youkan/worlds/my-world.yaml' },
        }));
        await publish(server.deps, { worldPath: 'w.yaml', credential });
        const out = fakeDeps({ 'w.yaml': worldYaml }, () => ({ status: 500, body: {} }));
        await publish(out.deps, { worldPath: 'w.yaml', credential, outDir: 'dist' });
        expect((server.requests[0]?.body as { signature: unknown } | undefined)?.signature).toEqual(
            JSON.parse(out.files['dist/w.sig.json'] ?? '{}'),
        );
    });

    it('lock に固定されていない mod があれば、サーバーに送る前に止める', async () => {
        const withMod = worldYaml.replace(
            'initialEntities: []',
            [
                'initialEntities:',
                '    - id: tray',
                '      transform: { x: 0, y: 0, z: 0, w: 10, h: 10, scale: 1, rotation: 0 }',
                '      components:',
                '        - type: pen:tray',
                '          data: {}',
            ].join('\n'),
        );
        const { deps, requests } = fakeDeps({ 'w.yaml': withMod }, () => ({ status: 200, body: {} }));
        await expect(publish(deps, { worldPath: 'w.yaml', credential })).rejects.toThrow(/固定されていない/);
        expect(requests).toEqual([]);
    });

    it('この版に無い本体の部品・項目（書き間違い）があれば、サーバーに送る前に止める', async () => {
        const withTypo = worldYaml.replace(
            'initialEntities: []',
            [
                'initialEntities:',
                '    - id: sign',
                '      transform: { x: 0, y: 0, z: 0, w: 10, h: 10, scale: 1, rotation: 0 }',
                '      components:',
                '        - type: core:txt',
                '          data: {}',
                '        - type: core:text',
                '          data: { text: a, colour: "#000000" }',
            ].join('\n'),
        );
        const { deps, requests } = fakeDeps({ 'w.yaml': withTypo }, () => ({ status: 200, body: {} }));
        const failure = publish(deps, { worldPath: 'w.yaml', credential });
        await expect(failure).rejects.toThrow(/core:txt/);
        await expect(failure).rejects.toThrow(/colour/);
        expect(requests).toEqual([]);
    });

    it('サムネイルが無ければ、サーバーに送る前に止める（外部ホスト向けも同じ）', async () => {
        const noThumbnail = worldYaml.replace('  thumbnail: https://example.com/thumbnail.png\n', '');
        for (const options of [{}, { outDir: 'out' }]) {
            const { deps, requests } = fakeDeps({ 'w.yaml': noThumbnail }, () => ({ status: 200, body: {} }));
            await expect(publish(deps, { worldPath: 'w.yaml', credential, ...options })).rejects.toThrow(/サムネイル/);
            expect(requests).toEqual([]);
        }
    });

    it('サーバーが断ったら、その理由で失敗する（取り消し済みの鍵など）', async () => {
        const { deps } = fakeDeps({ 'w.yaml': worldYaml }, () => ({
            status: 422,
            body: { error: 'この署名の鍵はあなたの有効な公開環境ではありません' },
        }));
        await expect(publish(deps, { worldPath: 'w.yaml', credential })).rejects.toThrow(
            'この署名の鍵はあなたの有効な公開環境ではありません',
        );
    });
});

describe('publish（外部ホスト向け --out）', () => {
    it('world.yaml と署名を書き出し、署名にはログインしたアカウントの作者を載せる（サーバーには送らない）', async () => {
        const { deps, requests, files } = fakeDeps({ 'worlds/w.yaml': worldYaml }, () => ({ status: 500, body: {} }));
        await publish(deps, { worldPath: 'worlds/w.yaml', credential, outDir: 'dist' });
        expect(requests).toEqual([]);
        expect(files['dist/w.yaml']).toBe(worldYaml);
        expect(JSON.parse(files['dist/w.sig.json'] ?? '{}')).toMatchObject({
            author: 'youkan@ubichill.com',
            subject: 'my-world',
            kind: 'world',
        });
    });

    it('--public-url を指定すると、書き出した内容と署名を公開先の URL でユーザーページに登録する', async () => {
        const { deps, requests, files } = fakeDeps({ 'worlds/w.yaml': worldYaml }, () => ({ status: 200, body: {} }));
        await publish(deps, {
            worldPath: 'worlds/w.yaml',
            credential,
            outDir: 'dist/worlds',
            publicUrl: 'https://youkan.github.io/worlds/worlds/',
        });
        expect(requests.map((r) => `${r.method} ${r.path}`)).toEqual(['PUT /api/v1/users/me/external-works']);
        expect(requests[0]?.body).toEqual({
            kind: 'world',
            url: 'https://youkan.github.io/worlds/worlds/w.yaml',
            yaml: worldYaml,
            lock: null,
            signature: JSON.parse(files['dist/worlds/w.sig.json'] ?? '{}'),
        });
    });

    it('登録に失敗しても、署名したファイルは書き出す（公開は止めない）', async () => {
        const { deps, files } = fakeDeps({ 'worlds/w.yaml': worldYaml }, () => ({ status: 503, body: {} }));
        await publish(deps, { worldPath: 'worlds/w.yaml', credential, outDir: 'dist', publicUrl: 'https://x.example' });
        expect(files['dist/w.sig.json']).toBeDefined();
    });

    it('--require-registration なら、登録に失敗したら失敗にする（CI で配置まで進ませない）', async () => {
        const { deps } = fakeDeps({ 'worlds/w.yaml': worldYaml }, () => ({ status: 503, body: {} }));
        await expect(
            publish(deps, {
                worldPath: 'worlds/w.yaml',
                credential,
                outDir: 'dist',
                publicUrl: 'https://x.example',
                requireRegistration: true,
            }),
        ).rejects.toThrow(RegistrationError);
    });
});

describe('publish（ワールドに含めた素材）', () => {
    it('--out は素材を <dir>/<名前>.assets/ に書き出す', async () => {
        const { deps, files, binaries } = fakeDeps(
            { 'worlds/w.yaml': assetWorldYaml() },
            () => ({ status: 500, body: {} }),
            { 'worlds/w.assets/hill.svg': HILL },
        );
        await publish(deps, { worldPath: 'worlds/w.yaml', credential, outDir: 'dist' });
        expect(files['dist/w.yaml']).toBe(assetWorldYaml());
        expect(binaries['dist/w.assets/hill.svg']).toEqual(HILL);
    });

    it('書き出し先が元の場所なら素材を写さない（CI の publish worlds/*.yaml --out=worlds）', async () => {
        const { deps, binaries } = fakeDeps({ 'worlds/w.yaml': assetWorldYaml() }, () => ({ status: 500, body: {} }), {
            'worlds/w.assets/hill.svg': HILL,
        });
        const writes: string[] = [];
        const writeBytes = deps.fs.writeBytes;
        deps.fs.writeBytes = (path, bytes) => {
            writes.push(path);
            writeBytes(path, bytes);
        };
        await publish(deps, { worldPath: 'worlds/w.yaml', credential, outDir: 'worlds/' });
        expect(writes).toEqual([]);
        expect(binaries['worlds/w.assets/hill.svg']).toEqual(HILL);
    });

    it('素材の中身が spec.assets のハッシュと違う・ファイルが無いなら、何も書き出さずに止める', async () => {
        const cases: Array<[Record<string, Uint8Array>, RegExp]> = [
            [
                { 'worlds/w.assets/hill.svg': new TextEncoder().encode('edited') },
                /ハッシュと合いません.*ubichill install/s,
            ],
            [{}, /素材のファイルがありません: worlds\/w\.assets\/hill\.svg/],
        ];
        for (const [binaries, error] of cases) {
            const { deps, files } = fakeDeps(
                { 'worlds/w.yaml': assetWorldYaml() },
                () => ({ status: 500, body: {} }),
                binaries,
            );
            await expect(publish(deps, { worldPath: 'worlds/w.yaml', credential, outDir: 'dist' })).rejects.toThrow(
                error,
            );
            expect(Object.keys(files)).toEqual(['worlds/w.yaml']);
        }
    });

    it('手元の素材を含むワールドは本体へ送らず、--out を案内する', async () => {
        const { deps, requests } = fakeDeps({ 'w.yaml': assetWorldYaml() }, () => ({ status: 200, body: {} }), {
            'w.assets/hill.svg': HILL,
        });
        const failure = publish(deps, { worldPath: 'w.yaml', credential });
        await expect(failure).rejects.toThrow(/--out で外部ホストに置いてください/);
        await expect(failure).rejects.toThrow(/素材 hill\.svg はこのサーバーに置けません/);
        expect(requests).toEqual([]);
    });

    it('エディタで上げた素材（ドライブのファイル名とハッシュが合う）だけなら本体へ送れる', async () => {
        const hash = `${'A'.repeat(42)}g`;
        const yamlText = assetWorldYaml(`sha256-${hash}=`).replaceAll('hill.svg', `${hash}.webp`);
        const { deps, requests } = fakeDeps({ 'w.yaml': yamlText }, () => ({
            status: 200,
            body: { url: 'https://ubichill.com/api/v1/authors/youkan/worlds/my-world.yaml' },
        }));
        await publish(deps, { worldPath: 'w.yaml', credential });
        expect(requests.map((r) => `${r.method} ${r.path}`)).toEqual(['PUT /api/v1/worlds']);
    });

    it('assertServerAssets: install で YAML を書き直す前に、手元の素材の参照で止める', () => {
        expect(() =>
            assertServerAssets(yaml.parse(worldYaml.replace('https://example.com/thumbnail.png', 'asset:t.png'))),
        ).toThrow(/素材 t\.png は手元のファイルです/);
        expect(() =>
            assertServerAssets(
                yaml.parse(worldYaml.replace('https://example.com/thumbnail.png', `asset:${'A'.repeat(42)}g.webp`)),
            ),
        ).not.toThrow();
        expect(() => assertServerAssets(yaml.parse(worldYaml))).not.toThrow();
    });

    it('spec.assets に無い参照・古い apiVersion は署名する前に止め、install を案内する', () => {
        const stale = assetWorldYaml().replace(/ {2}assets:\n.*\n/, '');
        expect(unpublishableReason({ definition: yaml.parse(stale), lock: null })).toMatch(
            /素材 hill\.svg が spec\.assets にありません.*ubichill install/,
        );
        const oldVersion = assetWorldYaml().replace('v1alpha2', 'v1alpha1');
        expect(unpublishableReason({ definition: yaml.parse(oldVersion), lock: null })).toMatch(
            /^ワールドの定義が正しくありません: apiVersion/,
        );
    });
});

describe('confirmEnvironment（--out の前にサーバーで確かめる）', () => {
    const run = (res: { status: number; body: Record<string, unknown> } | Error) =>
        confirmEnvironment(
            { request: async () => (res instanceof Error ? Promise.reject(res) : res) },
            { account: 'youkan@ubichill.com', server: 'https://ubichill.com' },
        );

    it('アカウントが一致すれば確認できた（サーバーに最終利用が残る）', async () => {
        await expect(run({ status: 200, body: { author: 'youkan@ubichill.com' } })).resolves.toBe('confirmed');
    });

    it('公開環境が取り消されている（401）なら止める', async () => {
        await expect(run({ status: 401, body: { code: 'invalid-token' } })).rejects.toThrow(/取り消されている/);
    });

    it('サーバーのアカウントが認証情報と違えば止める', async () => {
        await expect(run({ status: 200, body: { author: 'other@ubichill.com' } })).rejects.toThrow(/一致しません/);
    });

    it('サーバーに届かない・止まっているときは unreachable（呼び出し側は警告して続ける）', async () => {
        await expect(run(new Error('ECONNREFUSED'))).resolves.toBe('unreachable');
        await expect(run({ status: 503, body: {} })).resolves.toBe('unreachable');
    });
});
