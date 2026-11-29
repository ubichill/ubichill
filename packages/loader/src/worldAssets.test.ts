import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WorldDefinitionSchema } from '@ubichill/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
    assetFileReader,
    assetIntegrityOf,
    checkAssetFiles,
    describeAssetDrift,
    planWorldAssets,
    referencedAssetPaths,
    withWorldAssets,
    worldAssetsDirOf,
} from './worldAssets.ts';

const sri = (text: string) => `sha256-${createHash('sha256').update(text).digest('base64')}`;
const bytes = (text: string) => new TextEncoder().encode(text);
const DRIVE_HASH = `${'A'.repeat(42)}g`;

const image = (id: string, src: string, children: unknown[] = []) => ({
    id,
    transform: { x: 0, y: 0 },
    components: [{ type: 'core:image', data: { src } }],
    children,
});

/** スキーマの既定値に頼った、作者が手で書いたままの形（children・tags を書かない） */
const world = (spec: Record<string, unknown>, apiVersion: unknown = 'ubichill.com/v1alpha1') => ({
    apiVersion,
    kind: 'World',
    metadata: { name: 'room', version: '1.0.0' },
    spec: { displayName: 'Room', initialEntities: [], ...spec },
});

const files = (contents: Record<string, string>) => (path: string) =>
    contents[path] === undefined ? undefined : bytes(contents[path]);

describe('referencedAssetPaths', () => {
    it('サムネイル・背景の画像と動画・子の Entity の本体の画像まで集め、重複を除いてパスの順にする', () => {
        const raw = world({
            thumbnail: 'asset:thumb.png',
            environment: { backgroundImage: 'asset:sky.webp', backgroundVideo: 'asset:loop.mp4' },
            initialEntities: [
                {
                    id: 'hill',
                    transform: { x: 0, y: 0 },
                    components: [{ type: 'core:image', data: { src: 'asset:a/hill.svg' } }],
                    children: [image('tree', 'asset:a/hill.svg', [image('leaf', 'asset:leaf.png')])],
                },
            ],
        });
        expect(referencedAssetPaths(raw)).toEqual(['a/hill.svg', 'leaf.png', 'loop.mp4', 'sky.webp', 'thumb.png']);
    });

    it('URL・mod の Component の同じ名前の項目・書けないパスは素材として数えない', () => {
        const raw = world({
            thumbnail: 'https://example.com/t.png',
            initialEntities: [
                image('a', 'https://example.com/a.png'),
                {
                    id: 'b',
                    transform: { x: 0, y: 0 },
                    components: [{ type: 'pen:tray', data: { src: 'asset:x.svg' } }],
                },
                image('c', 'asset:../escape.svg'),
            ],
        });
        expect(referencedAssetPaths(raw)).toEqual([]);
    });

    it('spec.assets の中身が壊れていても参照は読める（書き直す側なので止めない）。spec を解釈できなければ空', () => {
        expect(referencedAssetPaths(world({ assets: { '../x': 'bad' }, thumbnail: 'asset:t.png' }))).toEqual(['t.png']);
        expect(referencedAssetPaths(world({ initialEntities: 'broken', thumbnail: 'asset:t.png' }))).toEqual([]);
        expect(referencedAssetPaths(null)).toEqual([]);
    });
});

describe('planWorldAssets', () => {
    it('中身のハッシュ（sha256 の base64・パディング付き）を計算し、素材を使うワールドは v1alpha2 にする', () => {
        const raw = world({ thumbnail: 'asset:t.png', initialEntities: [image('a', 'asset:a.svg')] });
        const plan = planWorldAssets(raw, files({ 't.png': 'PNG', 'a.svg': '<svg/>' }));
        expect(plan.missing).toEqual([]);
        expect(plan.update).toEqual({
            assets: { 'a.svg': sri('<svg/>'), 't.png': sri('PNG') },
            apiVersion: 'ubichill.com/v1alpha2',
        });
        expect(Object.keys(plan.update.assets)).toEqual(['a.svg', 't.png']);
    });

    it('ファイルの無い素材は missing に出す（推測でハッシュを書かない）', () => {
        const plan = planWorldAssets(world({ thumbnail: 'asset:t.png' }), files({}));
        expect(plan.missing).toEqual(['t.png']);
        expect(plan.update.assets).toEqual({});
    });

    it('ドライブのファイル名の素材は、手元に無ければ名前のハッシュを使い、あれば中身から計算する', () => {
        const raw = world({ thumbnail: `asset:${DRIVE_HASH}.webp` });
        expect(planWorldAssets(raw, files({})).update.assets).toEqual({
            [`${DRIVE_HASH}.webp`]: `sha256-${DRIVE_HASH}=`,
        });
        expect(planWorldAssets(raw, files({ [`${DRIVE_HASH}.webp`]: 'x' })).update.assets).toEqual({
            [`${DRIVE_HASH}.webp`]: sri('x'),
        });
    });

    it('requireFiles なら、ドライブのファイル名の素材も手元に無ければ missing にする（本体のリポジトリのワールド）', () => {
        const raw = world({ thumbnail: `asset:${DRIVE_HASH}.webp` });
        const plan = planWorldAssets(raw, files({}), { requireFiles: true });
        expect(plan.missing).toEqual([`${DRIVE_HASH}.webp`]);
        expect(plan.update.assets).toEqual({});
        expect(
            planWorldAssets(raw, files({ [`${DRIVE_HASH}.webp`]: 'x' }), { requireFiles: true }).update.assets,
        ).toEqual({ [`${DRIVE_HASH}.webp`]: sri('x') });
    });

    it('素材も奥の層も使わなければ v1alpha1 に戻す（古いサーバーでも読める）。奥の層だけでも v1alpha2', () => {
        expect(planWorldAssets(world({}, 'ubichill.com/v1alpha2'), files({})).update.apiVersion).toBe(
            'ubichill.com/v1alpha1',
        );
        const backdrop = world({
            initialEntities: [
                { id: 'sky', transform: { x: 0, y: 0 }, components: [{ type: 'sky:sky', overlay: 'backdrop' }] },
            ],
        });
        expect(planWorldAssets(backdrop, files({})).update.apiVersion).toBe('ubichill.com/v1alpha2');
    });

    it('知らない版（新しい ubichill のワールド）は書き換えない', () => {
        const raw = world({ thumbnail: 'asset:t.png' }, 'ubichill.com/v2');
        expect(planWorldAssets(raw, files({ 't.png': 'x' })).update.apiVersion).toBeUndefined();
    });
});

describe('withWorldAssets', () => {
    it('素材と版を入れるとスキーマに通る（入れる前は spec.assets に無い参照で断られる）', () => {
        const raw = world({ thumbnail: 'asset:t.png', assets: { 'old.png': sri('old') } });
        expect(WorldDefinitionSchema.safeParse(raw).success).toBe(false);
        const plan = planWorldAssets(raw, files({ 't.png': 'x' }));
        const parsed = WorldDefinitionSchema.parse(withWorldAssets(raw, plan.update));
        expect(parsed.spec.assets).toEqual({ 't.png': sri('x') });
        expect(parsed.apiVersion).toBe('ubichill.com/v1alpha2');
    });

    it('素材が無ければ spec.assets を外す。元の値は変えない', () => {
        const raw = world({ assets: { 'old.png': sri('old') } }, 'ubichill.com/v1alpha2');
        const next = withWorldAssets(raw, { assets: {}, apiVersion: 'ubichill.com/v1alpha1' });
        expect(next).toMatchObject({ apiVersion: 'ubichill.com/v1alpha1', spec: { displayName: 'Room' } });
        expect(next).not.toHaveProperty('spec.assets');
        expect(raw).toHaveProperty('spec.assets', { 'old.png': sri('old') });
    });
});

describe('describeAssetDrift', () => {
    it('足りない・中身が変わった・参照していない素材と、版の違いを分けて出す', () => {
        const raw = world({ assets: { 'a.svg': sri('a'), 'b.svg': sri('old'), 'c.svg': sri('c') } });
        const drift = describeAssetDrift(raw, {
            assets: { 'a.svg': sri('a'), 'b.svg': sri('new'), 'd.svg': sri('d') },
            apiVersion: 'ubichill.com/v1alpha2',
        });
        expect(drift).toEqual([
            'spec.assets に無い素材: d.svg',
            '中身が変わった素材: b.svg',
            '参照していない素材: c.svg',
            'apiVersion: ubichill.com/v1alpha1 → ubichill.com/v1alpha2',
        ]);
    });

    it('同じなら空（並びは問わない）', () => {
        const raw = world({ assets: { 'b.svg': sri('b'), 'a.svg': sri('a') } }, 'ubichill.com/v1alpha2');
        expect(
            describeAssetDrift(raw, {
                assets: { 'a.svg': sri('a'), 'b.svg': sri('b') },
                apiVersion: 'ubichill.com/v1alpha2',
            }),
        ).toEqual([]);
    });
});

describe('checkAssetFiles', () => {
    it('ファイルの無い素材と、中身がハッシュと違う素材を分ける', () => {
        const result = checkAssetFiles(
            { 'ok.svg': sri('ok'), 'gone.svg': sri('gone'), 'edited.svg': sri('before') },
            files({ 'ok.svg': 'ok', 'edited.svg': 'after' }),
        );
        expect(result).toEqual({ missing: ['gone.svg'], changed: ['edited.svg'] });
    });
});

describe('assetFileReader（YAML の隣の <名前>.assets/）', () => {
    const dir = { path: '' };
    beforeEach(() => {
        dir.path = mkdtempSync(join(tmpdir(), 'ubichill-world-assets-'));
    });
    afterEach(() => rmSync(dir.path, { recursive: true, force: true }));

    it('`worlds/default.yaml` の素材は `worlds/default.assets/` から読む。ディレクトリ・無いファイルは undefined', () => {
        const worldPath = join(dir.path, 'default.yaml');
        expect(worldAssetsDirOf(worldPath)).toBe(join(dir.path, 'default.assets'));
        expect(worldAssetsDirOf('w/World.YML')).toBe('w/World.assets');
        mkdirSync(join(dir.path, 'default.assets', 'sub', 'dir.png'), { recursive: true });
        writeFileSync(join(dir.path, 'default.assets', 'sub', 'hill.svg'), '<svg/>');
        const read = assetFileReader(worldPath);
        expect(read('sub/hill.svg')).toEqual(Buffer.from('<svg/>'));
        expect(read('sub/dir.png')).toBeUndefined();
        expect(read('missing.svg')).toBeUndefined();
        expect(assetIntegrityOf(read('sub/hill.svg') ?? new Uint8Array())).toBe(sri('<svg/>'));
    });
});
