import {
    createModLock,
    integrityOfDriveHash,
    type ModLockEntry,
    type WorldDefinition,
    WorldDefinitionSchema,
    withDriveAssets,
} from '@ubichill/shared';
import { describe, expect, it } from 'vitest';
import { guardsUnload, isUnsaved, loadedDefinition, savingChangesDefinition, withSavedFields } from './savedDefinition';

const entry = (id: string, version: string): ModLockEntry => ({
    id,
    version,
    manifestIntegrity: `sha256-${'A'.repeat(43)}=`,
    components: {},
});

const world = (spec: Partial<WorldDefinition['spec']> = {}): WorldDefinition => ({
    apiVersion: 'ubichill.com/v1alpha1',
    kind: 'World',
    metadata: { name: 'room', version: '1.0.0' },
    spec: { displayName: 'Room', capacity: { default: 10, max: 20 }, initialEntities: [], ...spec },
});

describe('withSavedFields', () => {
    const lock = createModLock({ pen: entry('pen', '2.1.0') });

    it('版・lock・保存した ubichill の版を埋め、latest の依存を固定する', () => {
        const saved = withSavedFields(
            world({ dependencies: [{ name: 'pen', source: { version: 'latest' } }] }),
            { lock, version: '1.0.1' },
            7,
        );
        expect(saved.metadata.version).toBe('1.0.1');
        expect(saved.spec.lock).toBe(lock);
        expect(saved.spec.requires).toEqual({ protocol: 7 });
        expect(saved.spec.dependencies).toEqual([{ name: 'pen', source: { version: '2.1.0' } }]);
    });

    it('依存の無いワールドに空の dependencies を作らない', () => {
        expect('dependencies' in withSavedFields(world(), { lock, version: '1.0.0' }, 7).spec).toBe(false);
    });

    it('固定した ubichill の版は、Host が新しくても上げない', () => {
        expect(
            withSavedFields(world({ requires: { protocol: 5 } }), { lock, version: '1.0.0' }, 7).spec.requires,
        ).toEqual({ protocol: 5 });
    });

    it('同じ項目で差し替え直しても変わらない（保存後に未保存の差分が出ない）', () => {
        const fields = { lock, version: '1.0.1' };
        const once = withSavedFields(
            world({ dependencies: [{ name: 'pen', source: { version: 'latest' } }] }),
            fields,
            7,
        );
        expect(withSavedFields(once, fields, 7)).toEqual(once);
    });

    it('保存を待つ間に足した Entity は残す', () => {
        const edited = world({
            initialEntities: [
                {
                    id: 'added',
                    transform: { x: 0, y: 0, z: 0, w: 1, h: 1, scale: 1, rotation: 0 },
                    components: [],
                    tags: [],
                    children: [],
                },
            ],
        });
        expect(withSavedFields(edited, { lock, version: '1.0.1' }, 7).spec.initialEntities).toHaveLength(1);
    });
});

describe('savingChangesDefinition', () => {
    it('ubichill の版と mod の版を固定済みなら変わらない（Host が新しくても）', () => {
        expect(
            savingChangesDefinition(
                world({ requires: { protocol: 5 }, dependencies: [{ name: 'pen', source: { version: '2.1.0' } }] }),
            ),
        ).toBe(false);
    });

    it('ubichill の版をまだ固定していなければ変わる', () => {
        expect(savingChangesDefinition(world())).toBe(true);
    });

    it('latest の依存が残っていれば変わる', () => {
        expect(
            savingChangesDefinition(
                world({ requires: { protocol: 7 }, dependencies: [{ name: 'pen', source: { version: 'latest' } }] }),
            ),
        ).toBe(true);
    });
});

describe('guardsUnload: 再読み込み・タブを閉じる前に確認するか', () => {
    it('読み込んだ後に未保存の変更があるときだけ確認する', () => {
        expect(guardsUnload({ dirty: true, loading: false, loadError: null })).toBe(true);
        expect(guardsUnload({ dirty: false, loading: false, loadError: null })).toBe(false);
    });

    it('読み込み中・読み込みに失敗したときは、保存していない状態でも確認しない（読み込み直せるように）', () => {
        expect(guardsUnload({ dirty: true, loading: true, loadError: null })).toBe(false);
        expect(guardsUnload({ dirty: true, loading: false, loadError: 'HTTP 500' })).toBe(false);
    });

    it('空のエラー文字列は失敗として扱わない', () => {
        expect(guardsUnload({ dirty: true, loading: false, loadError: '' })).toBe(true);
    });
});

describe('loadedDefinition: 読み込んだワールド', () => {
    const hash = 'h'.repeat(43);
    const drivePath = `${hash}.webp`;
    // サーバーはスキーマに通した定義を返す（spec.assets は spec の途中・CLI で書いた素材も混ざる）
    const stored = () =>
        WorldDefinitionSchema.parse({
            apiVersion: 'ubichill.com/v1alpha2',
            kind: 'World',
            metadata: { name: 'room', version: '1.2.0' },
            spec: {
                displayName: 'Room',
                thumbnail: 'asset:thumb.png',
                assets: {
                    'thumb.png': 'sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=',
                    [drivePath]: integrityOfDriveHash(hash),
                },
                dependencies: [],
                initialEntities: [
                    {
                        id: 'hill',
                        transform: { x: 0, y: 0 },
                        components: [{ type: 'core:image', data: { src: `asset:${drivePath}` } }],
                    },
                ],
            },
        });

    it('素材を含むワールドを読み込んだだけでは未保存にならない（編集のたびに通す形と同じ）', () => {
        const { definition, savedYaml } = loadedDefinition(stored());
        expect(isUnsaved(definition, savedYaml)).toBe(false);
        // エディタは編集のたびに withDriveAssets を通す
        expect(isUnsaved(withDriveAssets(definition), savedYaml)).toBe(false);
    });

    it('外した素材が残っていた定義も、読み込みでは未保存にしない。編集すれば未保存になる', () => {
        const old = stored();
        const leftover = { ...old, spec: { ...old.spec, thumbnail: undefined } };
        const { definition, savedYaml } = loadedDefinition(leftover);
        expect(Object.keys(definition.spec.assets ?? {})).toEqual([drivePath]);
        expect(isUnsaved(withDriveAssets(definition), savedYaml)).toBe(false);
        const edited = withDriveAssets({ ...definition, spec: { ...definition.spec, displayName: 'Room 2' } });
        expect(isUnsaved(edited, savedYaml)).toBe(true);
    });

    it('保存していないワールドは未保存とする', () => {
        expect(isUnsaved(world(), null)).toBe(true);
    });
});
