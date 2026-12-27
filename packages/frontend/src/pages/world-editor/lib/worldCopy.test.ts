import { createModLock, type ModLockEntry } from '@ubichill/shared';
import { describe, expect, it, vi } from 'vitest';
import yaml from 'yaml';
import { loadWorldCopy, worldCopy } from './worldCopy';

const entry = (id: string, version: string): ModLockEntry => ({
    id,
    version,
    manifestIntegrity: `sha256-${'A'.repeat(43)}=`,
    components: {},
});
const source = {
    apiVersion: 'ubichill.com/v1alpha1' as const,
    kind: 'World' as const,
    metadata: { name: 'chillwa', version: '1.1.0', author: { name: 'ようかん' } },
    spec: {
        displayName: 'ちるわ',
        capacity: { default: 10, max: 20 },
        dependencies: [{ name: 'pen', source: { url: 'https://ubichill.github.io/ubichill/mods', version: 'latest' } }],
        initialEntities: [],
        permissions: { allowGuestCreate: true, allowGuestDelete: false },
        lock: createModLock({ stale: entry('stale', '0.1.0') }),
    },
};
const lock = createModLock({ pen: entry('pen', '2.1.0') });

const parent = { url: 'https://example.com/home.yaml', displayName: 'ちるわ' };

describe('worldCopy', () => {
    it('名前を新しくし、版は 1.0.0 から。作者の表示は持ち込まず、ほかの設定（権限など）はそのまま', () => {
        const copy = worldCopy(source, 'newname', parent, lock);
        expect(copy.metadata).toEqual({ name: 'newname', version: '1.0.0', remixOf: parent });
        expect(copy.spec.displayName).toBe('ちるわ（リミックス）');
        expect(source.spec.displayName).toBe('ちるわ');
        expect(copy.spec.permissions).toEqual(source.spec.permissions);
        expect(copy.spec.dependencies).toEqual(source.spec.dependencies);
    });

    it('コピーをさらにリミックスすると直前の親だけを記録し、URL の秘密を持ち出さない', () => {
        const first = worldCopy(source, 'first', parent, lock);
        const second = worldCopy(
            first,
            'second',
            { url: 'https://me:pw@cdn.test/first.yaml?token=secret#more', displayName: '家' },
            lock,
        );
        expect(second.metadata.remixOf).toEqual({ url: 'https://cdn.test/first.yaml', displayName: '家' });
        expect(first.metadata.remixOf).toEqual(parent);
    });

    it('lock はサーバーで確かめた元のワールドのものを使う（YAML に書かれた lock は使わない）', () => {
        expect(worldCopy(source, 'n', parent, lock).spec.lock).toEqual(lock);
        expect(worldCopy(source, 'n', parent, undefined).spec).not.toHaveProperty('lock');
    });
});

describe('loadWorldCopy', () => {
    const resolved = (url: string) => ({
        id: 'chillwa',
        displayName: 'ちるわ',
        source: { kind: 'local' as const, url },
        lock,
    });
    const existingNames = async () => ['ちるわ（リミックス）'];
    it('サーバーで解決した取得元から YAML を読み、コピーにする', async () => {
        const fetchText = vi.fn(async () => yaml.stringify(source));
        const copy = await loadWorldCopy('https://example.com/w.yaml', {
            resolve: async () => resolved('https://cdn.example.com/w.yaml'),
            existingNames,
            fetchText,
            newName: () => 'fresh',
        });
        expect(fetchText).toHaveBeenCalledWith('https://cdn.example.com/w.yaml');
        expect(copy.metadata.name).toBe('fresh');
        expect(copy.spec.displayName).toBe('ちるわ（リミックス 2）');
        expect(copy.metadata.remixOf).toEqual({
            url: 'https://cdn.example.com/w.yaml',
            displayName: 'ちるわ',
            worldId: 'chillwa',
        });
        expect(copy.spec.lock).toEqual(lock);
    });

    it('含めた素材は、元のワールドの隣の URL にする（このサーバーには中身が無い）', async () => {
        const integrity = 'sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=';
        const withAssets = {
            ...source,
            apiVersion: 'ubichill.com/v1alpha2',
            spec: {
                ...source.spec,
                thumbnail: 'asset:thumbnail.png',
                assets: { 'thumbnail.png': integrity, 'art/hill.svg': integrity },
                initialEntities: [
                    {
                        id: 'hill',
                        transform: { x: 0, y: 0 },
                        components: [{ type: 'core:image', data: { src: 'asset:art/hill.svg' } }],
                    },
                ],
            },
        };
        const copy = await loadWorldCopy('https://example.com/w.yaml', {
            resolve: async () => resolved('https://cdn.example.com/worlds/w.yaml'),
            existingNames,
            fetchText: async () => yaml.stringify(withAssets),
            newName: () => 'fresh',
        });
        expect(copy.spec.thumbnail).toBe('https://cdn.example.com/worlds/w.assets/thumbnail.png?v=47DEQpj8HBSa-_TI');
        expect(copy.spec.initialEntities[0]?.components[0]?.data.src).toBe(
            'https://cdn.example.com/worlds/w.assets/art/hill.svg?v=47DEQpj8HBSa-_TI',
        );
    });

    it('GitHub の blob の URL のワールドは、YAML も素材も raw の URL から読む', async () => {
        const integrity = 'sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=';
        const blob = 'https://github.com/o/r/blob/main/worlds/w.yaml';
        const fetchText = vi.fn(async () =>
            yaml.stringify({
                ...source,
                apiVersion: 'ubichill.com/v1alpha2',
                spec: { ...source.spec, thumbnail: 'asset:thumbnail.png', assets: { 'thumbnail.png': integrity } },
            }),
        );
        const copy = await loadWorldCopy(blob, {
            resolve: async () => resolved(blob),
            existingNames,
            fetchText,
            newName: () => 'fresh',
        });
        expect(fetchText).toHaveBeenCalledWith('https://raw.githubusercontent.com/o/r/main/worlds/w.yaml');
        expect(copy.spec.thumbnail).toBe(
            'https://raw.githubusercontent.com/o/r/main/worlds/w.assets/thumbnail.png?v=47DEQpj8HBSa-_TI',
        );
    });

    it('ワールドの形でない YAML は失敗する', async () => {
        await expect(
            loadWorldCopy('https://example.com/w.yaml', {
                resolve: async () => resolved('https://example.com/w.yaml'),
                existingNames,
                fetchText: async () => 'kind: Mod\n',
                newName: () => 'fresh',
            }),
        ).rejects.toThrow('ワールドの YAML を読めません');
    });
});
