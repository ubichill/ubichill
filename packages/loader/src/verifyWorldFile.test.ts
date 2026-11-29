import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { signWorld } from '@ubichill/shared';
import { recordingLogger, silentLogger } from '@ubichill/terminal';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import yaml from 'yaml';
import { runVerifyWorld } from './verifyWorldFile';
import { generateSigningKeyPkcs8, importSigningKey, webWorldCrypto } from './worldCrypto';

// RFC 8032 §7.1 TEST 1（空メッセージ）。PKCS8 = 固定プレフィックス + 32byte seed。
const RFC8032_SEED = '9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60';
const RFC8032_PUBLIC = 'd75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a';
const RFC8032_SIG =
    'e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e065224901555fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b';

const VALID_WORLD_YAML = [
    'apiVersion: ubichill.com/v1alpha1',
    'kind: World',
    'metadata:',
    '  name: my-world',
    '  version: 1.0.0',
    'spec:',
    '  displayName: A',
    '  capacity: { default: 2, max: 4 }',
    '  initialEntities: []',
    '',
].join('\n');

const hexToBase64 = (hex: string): string => Buffer.from(hex, 'hex').toString('base64');
const hexToBase64Url = (hex: string): string => Buffer.from(hex, 'hex').toString('base64url');

describe('worldCrypto（WebCrypto 実装）', () => {
    it('RFC 8032 のテストベクタと一致する（鍵の取り込み・公開鍵導出・署名）', async () => {
        const key = await importSigningKey(hexToBase64(`302e020100300506032b657004220420${RFC8032_SEED}`));
        expect(key.publicKey).toBe(hexToBase64Url(RFC8032_PUBLIC));
        expect(await key.sign('')).toBe(hexToBase64Url(RFC8032_SIG));
        expect(await webWorldCrypto.verifyEd25519(key.publicKey, '', hexToBase64Url(RFC8032_SIG))).toBe(true);
    });

    it('sha256 は既知値と一致する', async () => {
        expect(await webWorldCrypto.sha256Base64('abc')).toBe('ungWv48Bz+pBQUDeXa4iI7ADYaOWF3qctBD/YfIAFa0=');
    });

    it('壊れた鍵・署名でも throw せず false', async () => {
        expect(await webWorldCrypto.verifyEd25519('短すぎる', 'm', 'x')).toBe(false);
    });
});

describe('ubichill verify <world.yaml>（署名が今の内容に対して有効か）', () => {
    const dir = { path: '' };
    const world = () => join(dir.path, 'w.yaml');
    const sig = () => join(dir.path, 'w.sig.json');
    const writeSigned = async (author: string, worldYaml = VALID_WORLD_YAML) => {
        const key = await importSigningKey(await generateSigningKeyPkcs8());
        const signature = await signWorld({ definition: yaml.parse(worldYaml), lock: null }, key, webWorldCrypto, {
            author,
        });
        writeFileSync(sig(), JSON.stringify(signature));
    };

    beforeEach(() => {
        dir.path = mkdtempSync(join(tmpdir(), 'ubichill-verify-'));
        writeFileSync(world(), VALID_WORLD_YAML);
        process.exitCode = undefined;
    });
    afterEach(() => {
        rmSync(dir.path, { recursive: true, force: true });
        process.exitCode = undefined;
        vi.restoreAllMocks();
    });

    it('作者付きの有効な署名は合格', async () => {
        await writeSigned('youkan@ubichill.com');
        const { logger, entries } = recordingLogger();
        await runVerifyWorld([world()], logger);
        expect(process.exitCode).toBeUndefined();
        expect(entries.map((e) => e.level)).toEqual(['success']);
    });

    it('署名の後に内容が変わると不合格で、直し方（ubichill publish）を出す', async () => {
        await writeSigned('youkan@ubichill.com');
        writeFileSync(world(), VALID_WORLD_YAML.replace('displayName: A', 'displayName: B'));
        const { logger, entries } = recordingLogger();
        await runVerifyWorld([world()], logger);
        expect(process.exitCode).toBe(1);
        expect(entries).toEqual([
            { level: 'error', message: expect.stringContaining('ubichill publish で署名し直して') },
        ]);
    });

    it('署名ファイルが無ければ不合格（未署名を合格にしない）', async () => {
        await runVerifyWorld([world()], silentLogger);
        expect(process.exitCode).toBe(1);
    });

    it('作者アカウントの無い署名は不合格（作者は必須）', async () => {
        await writeSigned('youkan@ubichill.com');
        const { author: _author, ...withoutAuthor } = JSON.parse(readFileSync(sig(), 'utf-8')) as Record<
            string,
            unknown
        >;
        writeFileSync(sig(), JSON.stringify(withoutAuthor));
        await runVerifyWorld([world()], silentLogger);
        expect(process.exitCode).toBe(1);
    });

    it('署名が有効でも、隣の素材のファイルが spec.assets のハッシュと合わなければ不合格（署名が守るのはハッシュだけ）', async () => {
        const sri = (text: string) => `sha256-${createHash('sha256').update(text).digest('base64')}`;
        const drive = `${'A'.repeat(42)}g.webp`;
        const withAssets = VALID_WORLD_YAML.replace(
            'apiVersion: ubichill.com/v1alpha1',
            'apiVersion: ubichill.com/v1alpha2',
        )
            .replace('  displayName: A', '  displayName: A\n  thumbnail: asset:t.png')
            .replace(
                '  initialEntities: []',
                [
                    `  assets:\n    t.png: ${sri('PNG')}\n    ${drive}: sha256-${'A'.repeat(42)}g=`,
                    '  initialEntities:',
                    '    - id: d',
                    '      transform: { x: 0, y: 0 }',
                    '      components:',
                    `        - { type: core:image, data: { src: "asset:${drive}" } }`,
                ].join('\n'),
            );
        writeFileSync(world(), withAssets);
        await writeSigned('youkan@ubichill.com', withAssets);
        mkdirSync(join(dir.path, 'w.assets'));
        writeFileSync(join(dir.path, 'w.assets', 't.png'), 'PNG');
        // 手元に無いドライブの素材（中身は本体にある）は確かめない
        await runVerifyWorld([world()], silentLogger);
        expect(process.exitCode).toBeUndefined();
        // 本体のリポジトリのワールドは、ドライブのファイル名の素材もファイルを要る
        const required = recordingLogger();
        await runVerifyWorld([world(), '--require-asset-files'], required.logger);
        expect(process.exitCode).toBe(1);
        expect(required.entries).toEqual([
            {
                level: 'error',
                message: expect.stringContaining(`ファイルが無い: ${join(dir.path, 'w.assets', drive)}`),
            },
        ]);
        process.exitCode = undefined;

        writeFileSync(join(dir.path, 'w.assets', 't.png'), 'edited');
        const { logger, entries } = recordingLogger();
        await runVerifyWorld([world()], logger);
        expect(process.exitCode).toBe(1);
        expect(entries).toEqual([
            { level: 'error', message: expect.stringContaining(`中身が違う: ${join(dir.path, 'w.assets', 't.png')}`) },
        ]);
    });

    it('YAML 以外を渡したら使い方を示す', async () => {
        await expect(runVerifyWorld(['w.json'], silentLogger)).rejects.toThrow(/usage/);
    });
});
