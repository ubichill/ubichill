import { describe, expect, it } from 'vitest';
import {
    collectModIds,
    DependencySourceSchema,
    InitialEntitiesSchema,
    type InitialEntity,
    requiredLockModIds,
    type WorldSource,
    WorldSourceKind,
    worldOriginDomain,
    worldShareUrl,
} from './world.schema';

describe('worldShareUrl', () => {
    it('外部 YAML は閲覧中の Ubichill 上の共有 URL で包める', () => {
        const raw = 'https://raw.githubusercontent.com/o/r/main/worlds/chillwa.yaml';
        expect(worldShareUrl(raw, 'https://ubichill.example/')).toBe(
            `https://ubichill.example/world?url=${encodeURIComponent(raw)}`,
        );
    });

    it('本体のワールドの URL は /@handle/name の共有 URL にする', () => {
        expect(worldShareUrl('https://peer.example/api/v1/authors/youkan/worlds/chillwa.yaml')).toBe(
            'https://peer.example/@youkan/chillwa',
        );
    });

    it('viewerOrigin なしの旧呼び出しは従来形式を維持する', () => {
        expect(worldShareUrl('https://peer.example/api/v1/worlds/chillwa')).toBe('https://peer.example/world/chillwa');
        const raw = 'https://raw.githubusercontent.com/o/r/main/worlds/chillwa.yaml';
        expect(worldShareUrl(raw)).toBe(raw);
    });
});

describe('worldOriginDomain', () => {
    it('ローカルは null（何も出さない）', () => {
        const s: WorldSource = {
            kind: WorldSourceKind.Local,
            url: 'https://me.example/api/v1/authors/youkan/worlds/w1.yaml',
        };
        expect(worldOriginDomain(s)).toBeNull();
    });

    it('リモートインスタンスは originInstance の host を返す', () => {
        const s: WorldSource = {
            kind: WorldSourceKind.RemoteInstance,
            url: 'https://peer.example/api/v1/authors/youkan/worlds/w1.yaml',
            originInstance: 'https://peer.example',
        };
        expect(worldOriginDomain(s)).toBe('peer.example');
    });

    it('originInstance 無しは url の host にフォールバック', () => {
        const s: WorldSource = {
            kind: WorldSourceKind.RemoteInstance,
            url: 'https://peer.example:8080/api/v1/worlds/w1?x=1',
        };
        expect(worldOriginDomain(s)).toBe('peer.example:8080');
    });

    it('GitHub/URL も host を返す（今はドメイン表示）', () => {
        expect(
            worldOriginDomain({
                kind: WorldSourceKind.GitHub,
                url: 'https://raw.githubusercontent.com/o/r/main/w.yaml',
            }),
        ).toBe('raw.githubusercontent.com');
        expect(worldOriginDomain({ kind: WorldSourceKind.Url, url: 'http://example.com/w.yaml' })).toBe('example.com');
    });
});

describe('DependencySourceSchema', () => {
    it('url なし（ローカル）を受け付ける（version は省略時 "latest" が補われる）', () => {
        expect(DependencySourceSchema.parse({})).toEqual({ version: 'latest' });
    });

    it('url あり（外部 mod）を受け付ける', () => {
        expect(DependencySourceSchema.parse({ url: 'https://example.com/mods' })).toEqual({
            url: 'https://example.com/mods',
            version: 'latest',
        });
    });

    it('旧 type は余剰プロパティとして無視される（url の有無で同じ結果になる）', () => {
        expect(DependencySourceSchema.parse({ type: 'local' })).toEqual({ version: 'latest' });
        expect(DependencySourceSchema.parse({ type: 'url', url: 'https://example.com/mods' })).toEqual({
            url: 'https://example.com/mods',
            version: 'latest',
        });
        expect(DependencySourceSchema.parse({ type: 'repository', path: 'mods/pen' })).toEqual({
            version: 'latest',
        });
    });

    it('未知の余剰プロパティ（旧 path 等）は無視される', () => {
        const parsed = DependencySourceSchema.parse({ path: 'mods/pen', extra: 'x' });
        expect(parsed).not.toHaveProperty('path');
        expect(parsed).not.toHaveProperty('extra');
    });

    it('version は完全一致 (x.y.z) を受け付ける', () => {
        expect(DependencySourceSchema.parse({ version: '1.2.3' })).toEqual({ version: '1.2.3' });
    });

    it('version は省略可能だが、解決後は必ず "latest" が明示される（暗黙の最新追従を残さない）', () => {
        expect(DependencySourceSchema.parse({})).toEqual({ version: 'latest' });
    });

    it('version: "latest" を明示的に指定できる（常に最新を追う、を意図が読める形で書ける）', () => {
        expect(DependencySourceSchema.parse({ version: 'latest' })).toEqual({ version: 'latest' });
    });

    it('semver レンジ指定 (^, ~) は拒否される（"latest" 以外の非semver文字列は不可）', () => {
        expect(() => DependencySourceSchema.parse({ version: '^1.2.3' })).toThrow();
        expect(() => DependencySourceSchema.parse({ version: '~1.2.3' })).toThrow();
        expect(() => DependencySourceSchema.parse({ version: 'stable' })).toThrow();
    });
});

describe('core:collider world validation', () => {
    const entity = (component: InitialEntity['components'][number]): InitialEntity => ({
        id: 'player',
        transform: { x: 0, y: 0, z: 0, scale: 1, rotation: 0 },
        components: [component],
        tags: [],
        children: [],
    });

    it('有効なbuilt-in colliderを受け付け、mod依存として収集しない', async () => {
        const input = [entity({ type: 'core:collider', data: { shape: 'rect', size: { w: 20, h: 10 } } })];
        expect(InitialEntitiesSchema.parse(input)).toEqual(input);
        expect(collectModIds(input)).toEqual([]);
    });

    it('rectのsize: entityでUIとColliderのEntity寸法共有を許可する', () => {
        const input = [entity({ type: 'core:collider', data: { shape: 'rect', size: 'entity' } })];
        expect(() => InitialEntitiesSchema.parse(input)).not.toThrow();
    });

    it('この版が知らない core の部品は、断らずに data ごと残し、mod として数えない', () => {
        const input = [entity({ type: 'core:teleporter', data: { targets: ['door'] } })];
        expect(InitialEntitiesSchema.parse(input)[0]?.components[0]).toMatchObject({
            type: 'core:teleporter',
            data: { targets: ['door'] },
        });
        expect(collectModIds(input)).toEqual([]);
        expect(requiredLockModIds({ initialEntities: input })).toEqual([]);
    });

    it('知っている部品の値の誤りは断る', () => {
        expect(() =>
            InitialEntitiesSchema.parse([
                entity({ type: 'core:collider', data: { shape: 'rect', size: { w: -1, h: 1 } } }),
            ]),
        ).toThrow();
    });
});

describe('core:video world validation', () => {
    const entity = (component: InitialEntity['components'][number]): InitialEntity => ({
        id: 'tv',
        transform: { x: 0, y: 0, z: 0, w: 640, h: 360, scale: 1, rotation: 0 },
        components: [component],
        tags: [],
        children: [],
    });

    it('data が空でも受け付け、mod 依存として収集しない', () => {
        const input = [entity({ type: 'core:video', data: {} })];
        expect(() => InitialEntitiesSchema.parse(input)).not.toThrow();
        expect(collectModIds(input)).toEqual([]);
    });

    it('fit は contain / cover だけ。YouTube のページは読む側では断らない（書く側が知らせる。サイトを足しても前のワールドが読める）', () => {
        expect(() =>
            InitialEntitiesSchema.parse([entity({ type: 'core:video', data: { src: 'https://x.example/a.mp4' } })]),
        ).not.toThrow();
        expect(() => InitialEntitiesSchema.parse([entity({ type: 'core:video', data: { fit: 'stretch' } })])).toThrow();
        expect(() =>
            InitialEntitiesSchema.parse([entity({ type: 'core:video', data: { src: 'https://youtu.be/abc' } })]),
        ).not.toThrow();
    });

    it('廃止した core:media を置いた前の版のワールドも読める（知らない本体の部品として残し、mod 依存にしない）', () => {
        const input = [entity({ type: 'core:media', data: { fit: 'cover' } })];
        expect(() => InitialEntitiesSchema.parse(input)).not.toThrow();
        expect(collectModIds(input)).toEqual([]);
    });
});

describe('core:ui world validation', () => {
    const entity = (component: InitialEntity['components'][number]): InitialEntity => ({
        id: 'sign',
        transform: { x: 0, y: 0, z: 0, w: 320, h: 160, scale: 1, rotation: 0 },
        components: [component],
        tags: [],
        children: [],
    });

    it('HTML 風の UI データを受け付け、mod 依存として収集しない', () => {
        const input = [entity({ type: 'core:ui', data: { markup: '<h2>ようこそ</h2>' } })];
        expect(() => InitialEntitiesSchema.parse(input)).not.toThrow();
        expect(collectModIds(input)).toEqual([]);
    });

    it('長すぎる UI データ・文字列でない値は拒否する。知らない項目は読む側では残すだけ', () => {
        const parse = (data: Record<string, unknown>) => () =>
            InitialEntitiesSchema.parse([entity({ type: 'core:ui', data })]);
        expect(parse({ markup: 'x'.repeat(20_001) })).toThrow();
        expect(parse({ markup: 42 })).toThrow();
        expect(parse({ markup: '', script: 'alert(1)' })).not.toThrow();
    });
});
