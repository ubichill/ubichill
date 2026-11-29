import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import yaml from 'yaml';

const db = vi.hoisted(() => ({
    worldRepository: {
        findByAuthorAndWorldName: vi.fn(),
        findByAuthorAndAlias: vi.fn(),
        findState: vi.fn(),
        findById: vi.fn(),
        saveDraft: vi.fn(),
        publish: vi.fn(),
    },
    userRepository: { findById: vi.fn(), findByHandle: vi.fn() },
    federationPeerRepository: { findAll: vi.fn(async () => []) },
}));
// servedWorldOf などの純粋な関数は本物を使う（接続は問い合わせるまで張らない）
vi.mock('@ubichill/db', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@ubichill/db')>()),
    ...db,
    authorKeyRepository: {},
}));

type Registry = typeof import('./worldRegistry')['worldRegistry'];

const DRIVE_HASH = 'h'.repeat(43);
const DRIVE_PATH = `${DRIVE_HASH}.webp`;
const DRIVE_SRI = `sha256-${DRIVE_HASH}=`;
const sri = (c: string) => `sha256-${c.repeat(43)}=`;
const official = { id: 'u-official', handle: 'ubichill' };
const alice = { id: 'u-alice', handle: 'alice' };

/** 素材をサムネイルに使う v1alpha2 の定義 */
const definitionWith = (name: string, assets: Record<string, string>, thumbnail = Object.keys(assets)[0]) => ({
    apiVersion: 'ubichill.com/v1alpha2',
    kind: 'World',
    metadata: { name, version: '1.0.0' },
    spec: {
        displayName: name,
        ...(thumbnail ? { thumbnail: `asset:${thumbnail}` } : {}),
        assets,
        initialEntities: [],
    },
});

const dir = mkdtempSync(path.join(tmpdir(), 'worlds-'));
const saved = {
    WORLDS_DIR: process.env.WORLDS_DIR,
    PUBLIC_BASE_URL: process.env.PUBLIC_BASE_URL,
    WORLDS_SERVE_UNSIGNED_REPOSITORY: process.env.WORLDS_SERVE_UNSIGNED_REPOSITORY,
};
const registry: { current?: Registry } = {};
const worldRegistry = (): Registry => {
    if (!registry.current) throw new Error('worldRegistry を読み込む前です');
    return registry.current;
};

beforeAll(async () => {
    writeFileSync(
        path.join(dir, 'home.yaml'),
        yaml.stringify(definitionWith('home', { 'deco/lantern.svg': sri('l') })),
    );
    // ファイルの名前と metadata.name が違っても、素材は YAML の隣（.lock.json と同じ並び）
    writeFileSync(path.join(dir, 'lobby-file.yaml'), yaml.stringify(definitionWith('lobby', { 'bg.png': sri('b') })));
    // spec.assets に無い素材を指す（定義が不正で配っていない）
    writeFileSync(path.join(dir, 'broken.yaml'), yaml.stringify(definitionWith('broken', {}, 'missing.png')));
    process.env.WORLDS_DIR = dir;
    process.env.PUBLIC_BASE_URL = 'https://ubichill.test';
    // 署名の無いリポジトリのワールドを公式の名義で配る（開発・プレビュー）
    process.env.WORLDS_SERVE_UNSIGNED_REPOSITORY = 'true';
    db.userRepository.findByHandle.mockImplementation(async (handle: string) =>
        [official, alice].find((u) => u.handle === handle),
    );
    registry.current = (await import('./worldRegistry')).worldRegistry;
    await worldRegistry().reloadWorlds();
});
afterAll(() => {
    for (const [key, value] of Object.entries(saved)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
    }
    rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => {
    db.worldRepository.findByAuthorAndWorldName.mockReset().mockResolvedValue(undefined);
    db.worldRepository.findByAuthorAndAlias.mockReset().mockResolvedValue(undefined);
    db.worldRepository.findState.mockReset().mockResolvedValue(undefined);
    db.worldRepository.saveDraft.mockReset();
    db.worldRepository.publish.mockReset();
    db.userRepository.findById.mockReset().mockResolvedValue(undefined);
});

describe('worldAssetHost（素材を配るワールドを探す）', () => {
    it('リポジトリのワールドは、配っている名義で探すと YAML を読んだままの定義と、YAML の隣の置き場所を返す', async () => {
        expect(await worldRegistry().worldAssetHost('ubichill', 'home')).toEqual({
            kind: 'repository',
            definition: expect.objectContaining({
                spec: expect.objectContaining({ assets: { 'deco/lantern.svg': sri('l') } }),
            }),
            assetsDir: path.join(dir, 'home.assets'),
        });
        expect(await worldRegistry().worldAssetHost('ubichill', 'lobby')).toMatchObject({
            kind: 'repository',
            assetsDir: path.join(dir, 'lobby-file.assets'),
        });
    });

    it('リポジトリのワールドでも、配っていないもの（ほかの名義・定義が不正）は返さない', async () => {
        expect(await worldRegistry().worldAssetHost('alice', 'home')).toBeUndefined();
        expect(await worldRegistry().worldAssetHost('ubichill', 'broken')).toBeUndefined();
        expect(await worldRegistry().worldAssetHost('ubichill', 'nothing')).toBeUndefined();
    });

    it('DB のワールドは配っている中身（公開中の版）を返し、公開中の版の後の下書きは見ない', async () => {
        const record = { id: 'w-made', authorId: alice.id, worldName: 'made', currentVersionId: 'v1' };
        const published = definitionWith('made', { [DRIVE_PATH]: DRIVE_SRI });
        const draft = definitionWith('made', { [`${'n'.repeat(43)}.webp`]: `sha256-${'n'.repeat(43)}=` });
        db.worldRepository.findByAuthorAndWorldName.mockImplementation(async (authorId: string, name: string) =>
            authorId === alice.id && name === 'made' ? record : undefined,
        );
        db.worldRepository.findState.mockResolvedValue({
            world: record,
            current: { id: 'v1', definition: published, lock: null, signature: null, version: '1.0.0' },
            draft: { worldId: 'w-made', definition: draft, lock: null },
        });
        expect(await worldRegistry().worldAssetHost('alice', 'made')).toEqual({
            kind: 'hosted',
            worldId: 'w-made',
            definition: published,
        });
        expect(db.worldRepository.findState).toHaveBeenCalledWith('w-made');
    });

    it('未公開の DB のワールドは下書きが配っている中身。以前の名前でもたどれる', async () => {
        const record = { id: 'w-renamed', authorId: alice.id, worldName: 'new-name', currentVersionId: null };
        const draft = definitionWith('new-name', { [DRIVE_PATH]: DRIVE_SRI });
        db.worldRepository.findByAuthorAndAlias.mockImplementation(async (authorId: string, name: string) =>
            authorId === alice.id && name === 'old-name' ? record : undefined,
        );
        db.worldRepository.findState.mockResolvedValue({
            world: record,
            draft: { worldId: 'w-renamed', definition: draft, lock: null },
        });
        expect(await worldRegistry().worldAssetHost('alice', 'old-name')).toEqual({
            kind: 'hosted',
            worldId: 'w-renamed',
            definition: draft,
        });
    });

    it('中身の無い DB のワールド・知らない作者は返さない', async () => {
        const record = { id: 'w-empty', authorId: alice.id, worldName: 'empty', currentVersionId: null };
        db.worldRepository.findByAuthorAndWorldName.mockResolvedValue(record);
        db.worldRepository.findState.mockResolvedValue({ world: record });
        expect(await worldRegistry().worldAssetHost('alice', 'empty')).toBeUndefined();
        expect(await worldRegistry().worldAssetHost('nobody', 'empty')).toBeUndefined();
    });
});

describe('saveBundle（DB に置くワールドの素材）', () => {
    it('ドライブのファイル名でない素材は、下書きでも DB を引く前に 400 の形で断る（最初の問題を伝える）', async () => {
        const result = await worldRegistry().saveBundle(alice.id, {
            definition: definitionWith('made', { 'bg.svg': sri('s'), [DRIVE_PATH]: sri('x') }),
            lock: null,
        });
        expect(result).toEqual({
            ok: false,
            reason: 'invalid-definition',
            message: '素材 bg.svg はこのサーバーに置けません（エディタで上げた素材だけ含められます）',
        });
        expect(db.userRepository.findById).not.toHaveBeenCalled();
        expect(db.worldRepository.saveDraft).not.toHaveBeenCalled();
    });

    it('ハッシュがファイル名と合わないドライブの素材も断る（公開でも）', async () => {
        const result = await worldRegistry().saveBundle(alice.id, {
            definition: definitionWith('made', { [DRIVE_PATH]: sri('x') }),
            lock: null,
            signature: { author: `alice@ubichill.test` },
        });
        expect(result).toEqual({
            ok: false,
            reason: 'invalid-definition',
            message: `素材 ${DRIVE_PATH} のハッシュがファイル名と合いません`,
        });
        expect(db.worldRepository.publish).not.toHaveBeenCalled();
    });

    it('ドライブの素材だけなら断らずに保存へ進む', async () => {
        const result = await worldRegistry().saveBundle(alice.id, {
            definition: definitionWith('made', { [DRIVE_PATH]: DRIVE_SRI }),
            lock: null,
        });
        // 作者を引くところまで進んだ（偽物の DB には作者がいない）
        expect(result).toMatchObject({ ok: false, reason: 'author-not-found' });
        expect(db.userRepository.findById).toHaveBeenCalledWith(alice.id);
    });
});
