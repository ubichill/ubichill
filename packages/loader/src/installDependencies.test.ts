/**
 * runInstall（`ubichill install`）の per-mod ソース切り替えを検証する。
 *
 * dependencies[].source.url がある mod だけ、そのURLから個別取得し
 * ModLockEntry.baseUrl に焼き込まれる（他ホストに配布された mod を acquireMod が
 * 正しく見つけられるようにする）ことを確認する。それ以外の mod は従来通り
 * --mods-dir 配下の fs から読む。dependencies[].source.version が pin されている
 * mod は、最新ポインタ（mod.json）を経由せずそのバージョンを直接取得する。
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ModLock } from '@ubichill/shared';
import { recordingLogger, silentLogger } from '@ubichill/terminal';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import yaml from 'yaml';
import { runInstall } from './installDependencies';

const REMOTE_BASE = 'https://cdn.example.test/mods';

function sri(text: string): string {
    return `sha256-${createHash('sha256').update(text).digest('base64')}`;
}

function lockEntryJson(id: string, version: string) {
    return JSON.stringify({ id, version, manifestIntegrity: sri(`${id}@${version}`), components: {} });
}

describe('runInstall', () => {
    let dir: string;

    beforeEach(() => {
        dir = mkdtempSync(join(tmpdir(), 'ubichill-genlock-'));
        // install は署名鍵があれば自動署名する。開発者の実鍵（~/.config/ubichill）を拾わないよう隔離する。
        vi.stubEnv('HOME', dir);
        vi.stubEnv('UBICHILL_SIGNING_KEY', '');
        vi.stubEnv('UBICHILL_SIGNING_KEY_FILE', '');
    });

    afterEach(() => {
        process.exitCode = 0;
        rmSync(dir, { recursive: true, force: true });
        vi.unstubAllGlobals();
        vi.unstubAllEnvs();
    });

    it('url のある依存だけそのURLから取得し baseUrl を焼き込む。他は --mods-dir の fs から読む', async () => {
        // ローカル mod（pen）: --mods-dir 配下に配置
        const modsDir = join(dir, 'mods');
        mkdirSync(join(modsDir, 'pen', 'v1.0.0'), { recursive: true });
        writeFileSync(join(modsDir, 'pen', 'mod.json'), JSON.stringify({ id: 'pen', version: '1.0.0' }));
        writeFileSync(join(modsDir, 'pen', 'v1.0.0', 'lock.json'), lockEntryJson('pen', '1.0.0'));

        // リモート mod（video-player）: dependencies[].source.url 経由で取得
        vi.stubGlobal(
            'fetch',
            vi.fn(async (url: string) => {
                if (url === `${REMOTE_BASE}/video-player/mod.json`) {
                    return { ok: true, json: async () => ({ id: 'video-player', version: '2.0.0' }) };
                }
                if (url === `${REMOTE_BASE}/video-player/v2.0.0/lock.json`) {
                    return { ok: true, json: async () => JSON.parse(lockEntryJson('video-player', '2.0.0')) };
                }
                return { ok: false, json: async () => null };
            }),
        );

        const worldPath = join(dir, 'world.yaml');
        writeFileSync(
            worldPath,
            [
                'apiVersion: ubichill.com/v1alpha1',
                'kind: World',
                'metadata:',
                '  name: test-world',
                '  version: 1.0.0',
                'spec:',
                '  displayName: test',
                '  dependencies:',
                '    - name: video-player',
                '      source:',
                `        url: ${REMOTE_BASE}`,
                '    - name: pen',
                '      source: {}',
                '  initialEntities:',
                '    - id: e1',
                '      tags: []',
                '      children: []',
                '      transform: { x: 0, y: 0, z: 0, scale: 1, rotation: 0 }',
                '      components:',
                '        - data: {}',
                '          type: video-player:screen',
                '    - id: e2',
                '      tags: []',
                '      children: []',
                '      transform: { x: 0, y: 0, z: 0, scale: 1, rotation: 0 }',
                '      components:',
                '        - data: {}',
                '          type: pen:pen',
            ].join('\n'),
            'utf-8',
        );

        const outPath = join(dir, 'world.lock.json');
        await runInstall([worldPath, `--mods-dir=${modsDir}`, `--out=${outPath}`], silentLogger);

        const lock = JSON.parse(readFileSync(outPath, 'utf-8')) as ModLock;
        expect(Object.keys(lock.mods).sort()).toEqual(['pen', 'video-player']);
        expect(lock.mods['video-player'].baseUrl).toBe(REMOTE_BASE);
        expect(lock.mods.pen.baseUrl).toBeUndefined();
    });

    it('全dependencyにsource.urlがあればfallback指定なしでportableなlockを作る', async () => {
        const firstBase = 'https://mods-a.example.test';
        const secondBase = 'https://mods-b.example.test';
        vi.stubGlobal(
            'fetch',
            vi.fn(async (url: string) => {
                const match = /^(https:\/\/mods-[ab]\.example\.test)\/([^/]+)\/mod\.json$/.exec(url);
                if (match) return { ok: true, json: async () => ({ id: match[2], version: '1.0.0' }) };
                const lockMatch = /^(https:\/\/mods-[ab]\.example\.test)\/([^/]+)\/v1\.0\.0\/lock\.json$/.exec(url);
                if (lockMatch) {
                    return { ok: true, json: async () => JSON.parse(lockEntryJson(lockMatch[2], '1.0.0')) };
                }
                return { ok: false, json: async () => null };
            }),
        );

        const worldPath = join(dir, 'world.yaml');
        writeFileSync(
            worldPath,
            [
                'apiVersion: ubichill.com/v1alpha1',
                'kind: World',
                'metadata: { name: portable, version: 1.0.0 }',
                'spec:',
                '  displayName: portable',
                '  dependencies:',
                '    - name: first',
                `      source: { url: ${firstBase}, version: latest }`,
                '    - name: second',
                `      source: { url: ${secondBase}, version: latest }`,
                '  initialEntities:',
                '    - id: root',
                '      transform: { x: 0, y: 0, z: 0, scale: 1, rotation: 0 }',
                '      components:',
                '        - { type: first:main, data: {} }',
                '        - { type: second:main, data: {} }',
            ].join('\n'),
            'utf-8',
        );

        const outPath = join(dir, 'world.lock.json');
        await runInstall([worldPath, `--out=${outPath}`], silentLogger);

        const lock = JSON.parse(readFileSync(outPath, 'utf-8')) as ModLock;
        expect(lock.mods.first.baseUrl).toBe(firstBase);
        expect(lock.mods.second.baseUrl).toBe(secondBase);
    });

    it('解決できないdependencyがあれば部分lockを書かず失敗する', async () => {
        const worldPath = join(dir, 'world.yaml');
        writeFileSync(
            worldPath,
            [
                'apiVersion: ubichill.com/v1alpha1',
                'kind: World',
                'metadata: { name: missing, version: 1.0.0 }',
                'spec:',
                '  displayName: missing',
                '  initialEntities:',
                '    - id: root',
                '      transform: { x: 0, y: 0, z: 0, scale: 1, rotation: 0 }',
                '      components:',
                '        - { type: missing:main, data: {} }',
            ].join('\n'),
            'utf-8',
        );

        const outPath = join(dir, 'world.lock.json');
        await runInstall([worldPath, `--out=${outPath}`], silentLogger);

        expect(process.exitCode).toBe(1);
        expect(existsSync(outPath)).toBe(false);
    });

    it('dependencies[].source.version が pin されていれば、mod.json の最新ではなく指定バージョンを lock する', async () => {
        const modsDir = join(dir, 'mods');
        mkdirSync(join(modsDir, 'pen', 'v1.0.0'), { recursive: true });
        mkdirSync(join(modsDir, 'pen', 'v2.0.0'), { recursive: true });
        // mod.json（最新ポインタ）は 2.0.0 を指すが、world 側は 1.0.0 に pin する
        writeFileSync(join(modsDir, 'pen', 'mod.json'), JSON.stringify({ id: 'pen', version: '2.0.0' }));
        writeFileSync(join(modsDir, 'pen', 'v1.0.0', 'lock.json'), lockEntryJson('pen', '1.0.0'));
        writeFileSync(join(modsDir, 'pen', 'v2.0.0', 'lock.json'), lockEntryJson('pen', '2.0.0'));

        const worldPath = join(dir, 'world.yaml');
        writeFileSync(
            worldPath,
            [
                'apiVersion: ubichill.com/v1alpha1',
                'kind: World',
                'metadata:',
                '  name: test-world',
                '  version: 1.0.0',
                'spec:',
                '  displayName: test',
                '  dependencies:',
                '    - name: pen',
                '      source:',
                '        version: 1.0.0',
                '  initialEntities:',
                '    - id: e1',
                '      tags: []',
                '      children: []',
                '      transform: { x: 0, y: 0, z: 0, scale: 1, rotation: 0 }',
                '      components:',
                '        - data: {}',
                '          type: pen:pen',
            ].join('\n'),
            'utf-8',
        );

        const outPath = join(dir, 'world.lock.json');
        await runInstall([worldPath, `--mods-dir=${modsDir}`, `--out=${outPath}`], silentLogger);

        const lock = JSON.parse(readFileSync(outPath, 'utf-8')) as ModLock;
        expect(lock.mods.pen.version).toBe('1.0.0');
    });

    describe('--check', () => {
        function writeSinglePenWorld(worldPath: string): void {
            writeFileSync(
                worldPath,
                [
                    'apiVersion: ubichill.com/v1alpha1',
                    'kind: World',
                    'metadata:',
                    '  name: test-world',
                    '  version: 1.0.0',
                    'spec:',
                    '  displayName: test',
                    '  dependencies:',
                    '    - name: pen',
                    '      source: {}',
                    '  initialEntities:',
                    '    - id: e1',
                    '      tags: []',
                    '      children: []',
                    '      transform: { x: 0, y: 0, z: 0, scale: 1, rotation: 0 }',
                    '      components:',
                    '        - data: {}',
                    '          type: pen:pen',
                ].join('\n'),
                'utf-8',
            );
        }

        function setUpPenMod(modsDir: string): void {
            mkdirSync(join(modsDir, 'pen', 'v1.0.0'), { recursive: true });
            writeFileSync(join(modsDir, 'pen', 'mod.json'), JSON.stringify({ id: 'pen', version: '1.0.0' }));
            writeFileSync(join(modsDir, 'pen', 'v1.0.0', 'lock.json'), lockEntryJson('pen', '1.0.0'));
        }

        it('ロックファイルが無ければ検証失敗として exitCode を立て、書き込みはしない', async () => {
            const modsDir = join(dir, 'mods');
            setUpPenMod(modsDir);
            const worldPath = join(dir, 'world.yaml');
            writeSinglePenWorld(worldPath);
            const outPath = join(dir, 'world.lock.json');

            const { logger, entries } = recordingLogger();
            await runInstall([worldPath, `--mods-dir=${modsDir}`, `--out=${outPath}`, '--check'], logger);

            expect(process.exitCode).toBe(1);
            expect(existsSync(outPath)).toBe(false);
            expect(entries).toEqual([
                { level: 'error', message: expect.stringContaining(`ubichill install ${worldPath}`) },
            ]);
            process.exitCode = 0;
        });

        it('現在の mod ビルドと一致していれば exitCode を立てない', async () => {
            const modsDir = join(dir, 'mods');
            setUpPenMod(modsDir);
            const worldPath = join(dir, 'world.yaml');
            writeSinglePenWorld(worldPath);
            const outPath = join(dir, 'world.lock.json');

            await runInstall([worldPath, `--mods-dir=${modsDir}`, `--out=${outPath}`], silentLogger);
            process.exitCode = 0;
            await runInstall([worldPath, `--mods-dir=${modsDir}`, `--out=${outPath}`, '--check'], silentLogger);

            expect(process.exitCode).toBe(0);
        });

        it('mod 再ビルドでハッシュが変わった(陳腐化した)ロックは検証失敗になる', async () => {
            const modsDir = join(dir, 'mods');
            setUpPenMod(modsDir);
            const worldPath = join(dir, 'world.yaml');
            writeSinglePenWorld(worldPath);
            const outPath = join(dir, 'world.lock.json');

            await runInstall([worldPath, `--mods-dir=${modsDir}`, `--out=${outPath}`], silentLogger);
            process.exitCode = 0;

            // mod を再ビルドしたが world 側の lock は再生成し忘れた、という状況を再現する。
            writeFileSync(join(modsDir, 'pen', 'v1.0.0', 'lock.json'), lockEntryJson('pen', '1.0.0-rebuilt'));

            const { logger, entries } = recordingLogger();
            await runInstall([worldPath, `--mods-dir=${modsDir}`, `--out=${outPath}`, '--check'], logger);

            expect(process.exitCode).toBe(1);
            expect(entries.map((e) => e.level)).toEqual(['error']);
        });
    });

    describe('ワールドに含めた素材（<名前>.assets/）', () => {
        // 作者が手で書いたまま: asset: の参照だけ書き、spec.assets も新しい版も書いていない
        const authored = [
            'apiVersion: ubichill.com/v1alpha1',
            'kind: World',
            'metadata:',
            '  name: hill-world',
            '  version: 1.0.0',
            'spec:',
            '  displayName: 丘 # 表示名',
            '  thumbnail: asset:thumbnail.png',
            '  environment:',
            '    backgroundColor: "#050b1f"',
            '  requires:',
            '    protocol: 1',
            '  initialEntities:',
            '    # 丘の絵',
            '    - id: hill',
            '      transform: { x: 0, y: 0, w: 100, h: 50 }',
            '      components:',
            '        - type: core:image',
            '          data: { src: asset:art/hill.svg }',
            '',
        ].join('\n');
        const paths = () => {
            const worldPath = join(dir, 'hill.yaml');
            return { worldPath, assetsDir: join(dir, 'hill.assets'), outPath: join(dir, 'hill.lock.json') };
        };
        const setUp = () => {
            const { worldPath, assetsDir } = paths();
            writeFileSync(worldPath, authored);
            mkdirSync(join(assetsDir, 'art'), { recursive: true });
            writeFileSync(join(assetsDir, 'thumbnail.png'), 'PNG');
            writeFileSync(join(assetsDir, 'art', 'hill.svg'), '<svg/>');
            // 参照していないファイルは spec.assets に入れない
            writeFileSync(join(assetsDir, 'unused.svg'), '<svg/>');
            return paths();
        };

        it('参照している素材のハッシュをパスの順に spec.assets へ書き、apiVersion を上げる（コメントは残す）', async () => {
            const { worldPath, outPath } = setUp();
            const { logger, entries } = recordingLogger();
            await runInstall([worldPath, `--out=${outPath}`], logger);
            expect(process.exitCode).toBe(0);
            const written = readFileSync(worldPath, 'utf-8');
            expect(written).toBe(
                authored
                    .replace('ubichill.com/v1alpha1', 'ubichill.com/v1alpha2')
                    .replace(
                        '  requires:',
                        `  assets:\n    art/hill.svg: ${sri('<svg/>')}\n    thumbnail.png: ${sri('PNG')}\n  requires:`,
                    ),
            );
            expect(entries).toEqual([
                {
                    level: 'success',
                    message: `${outPath} に mod を固定しました`,
                    detail: `mod 0/0  素材 2。${worldPath} に素材のハッシュを書きました`,
                },
            ]);
            // 書いた YAML は --check に通り、もう一度 install しても変わらない
            await runInstall([worldPath, `--out=${outPath}`, '--check'], silentLogger);
            expect(process.exitCode).toBe(0);
            await runInstall([worldPath, `--out=${outPath}`], silentLogger);
            expect(readFileSync(worldPath, 'utf-8')).toBe(written);
        });

        it('--check は素材の中身が変わった・参照を足したのに書き直していない YAML を、違いと直し方つきで落とす', async () => {
            const { worldPath, assetsDir, outPath } = setUp();
            await runInstall([worldPath, `--out=${outPath}`], silentLogger);
            const installed = readFileSync(worldPath, 'utf-8');
            writeFileSync(join(assetsDir, 'art', 'hill.svg'), '<svg>v2</svg>');

            const { logger, entries } = recordingLogger();
            await runInstall([worldPath, `--out=${outPath}`, '--check'], logger);
            expect(process.exitCode).toBe(1);
            expect(entries).toHaveLength(1);
            expect(entries[0]?.message).toContain('中身が変わった素材: art/hill.svg');
            expect(entries[0]?.message).toContain(`ubichill install ${worldPath}`);
            expect(readFileSync(worldPath, 'utf-8')).toBe(installed);
        });

        it('参照している素材のファイルが無ければ、どこに置くかを示して失敗し、何も書かない', async () => {
            const { worldPath, assetsDir, outPath } = setUp();
            rmSync(join(assetsDir, 'art', 'hill.svg'));
            for (const extra of [[], ['--check']]) {
                const { logger, entries } = recordingLogger();
                await runInstall([worldPath, `--out=${outPath}`, ...extra], logger);
                expect(process.exitCode).toBe(1);
                expect(entries).toEqual([
                    {
                        level: 'error',
                        message: `素材のファイルがありません: ${join(assetsDir, 'art', 'hill.svg')}\n${assetsDir}/ に置くか、asset: の参照を直してください`,
                    },
                ]);
                process.exitCode = 0;
            }
            expect(readFileSync(worldPath, 'utf-8')).toBe(authored);
            expect(existsSync(outPath)).toBe(false);
        });

        it('--require-asset-files なら、手元に無いドライブの素材を名前のハッシュで通さない（本体はファイルしか配らない）', async () => {
            const { worldPath, outPath } = setUp();
            const drive = `${'A'.repeat(42)}g.webp`;
            writeFileSync(worldPath, authored.replace('asset:art/hill.svg', `asset:${drive}`));
            await runInstall([worldPath, `--out=${outPath}`], silentLogger);
            expect(process.exitCode).toBe(0);
            await runInstall([worldPath, `--out=${outPath}`, '--check'], silentLogger);
            expect(process.exitCode).toBe(0);

            const { logger, entries } = recordingLogger();
            await runInstall([worldPath, `--out=${outPath}`, '--check', '--require-asset-files'], logger);
            expect(process.exitCode).toBe(1);
            expect(entries[0]?.message).toContain(`素材のファイルがありません: ${join(dir, 'hill.assets', drive)}`);
        });

        it('素材を使わなくなったら spec.assets を消し、apiVersion を v1alpha1 に戻す', async () => {
            const { worldPath, outPath } = setUp();
            await runInstall([worldPath, `--out=${outPath}`], silentLogger);
            writeFileSync(
                worldPath,
                readFileSync(worldPath, 'utf-8')
                    .replace('  thumbnail: asset:thumbnail.png\n', '  thumbnail: https://example.com/t.png\n')
                    .replace('asset:art/hill.svg', 'https://example.com/hill.svg'),
            );
            await runInstall([worldPath, `--out=${outPath}`], silentLogger);
            const parsed = yaml.parse(readFileSync(worldPath, 'utf-8'));
            expect(parsed.apiVersion).toBe('ubichill.com/v1alpha1');
            expect(parsed.spec).not.toHaveProperty('assets');
        });
    });
});
