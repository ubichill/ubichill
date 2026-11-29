import { describe, expect, it } from 'vitest';
import { WorldDefinitionSchema, WorldSourceKind } from '../schemas/world.schema';
import {
    assetBaseOf,
    assetRefUses,
    assetUrlOf,
    assetVersionOf,
    driveHashOfIntegrity,
    hostedAssetProblems,
    integrityOfDriveHash,
    WORLD_API_VERSION_V1ALPHA1,
    WORLD_API_VERSION_V1ALPHA2,
    withDriveAssets,
    withInitialEntities,
    worldApiVersionFor,
} from './assetRefs';
import { definitionToResolved } from './resolve';

const V2 = WORLD_API_VERSION_V1ALPHA2;
const HASH = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_AbCd'.padEnd(43, 'x').slice(0, 43);
const INTEGRITY = 'sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=';

const raw = (spec: Record<string, unknown>, apiVersion: string = V2) => ({
    apiVersion,
    kind: 'World',
    metadata: { name: 'home', version: '1.0.0' },
    spec: { displayName: 'Home', initialEntities: [], ...spec },
});
const parse = (spec: Record<string, unknown>, apiVersion?: string) =>
    WorldDefinitionSchema.safeParse(raw(spec, apiVersion));

const image = (id: string, src: string, children: unknown[] = []) => ({
    id,
    transform: { x: 0, y: 0 },
    components: [{ type: 'core:image', data: { src } }],
    children,
});

describe('定義の検証', () => {
    it('参照する素材は spec.assets に書く', () => {
        expect(
            parse({ assets: { 'hill.svg': INTEGRITY }, initialEntities: [image('a', 'asset:hill.svg')] }).success,
        ).toBe(true);
        const missing = parse({ initialEntities: [image('a', 'asset:hill.svg')] });
        expect(missing.success).toBe(false);
        expect(missing.error?.issues[0]?.path).toEqual(['spec', 'initialEntities', 0, 'components', 0, 'data', 'src']);
    });

    it('背景の動画には動画、画像の場所には画像だけ', () => {
        const assets = { 'bg.mp4': INTEGRITY, 'sky.webp': INTEGRITY };
        expect(parse({ assets, environment: { backgroundVideo: 'asset:bg.mp4' } }).success).toBe(true);
        expect(parse({ assets, environment: { backgroundVideo: 'asset:sky.webp' } }).success).toBe(false);
        expect(parse({ assets, environment: { backgroundImage: 'asset:bg.mp4' } }).success).toBe(false);
        expect(parse({ assets, thumbnail: 'asset:bg.mp4' }).success).toBe(false);
        expect(parse({ assets, thumbnail: 'asset:sky.webp' }).success).toBe(true);
    });

    it('素材のパスとハッシュの書き方を確かめる', () => {
        expect(parse({ assets: { '../hill.svg': INTEGRITY } }).success).toBe(false);
        expect(parse({ assets: { 'index.html': INTEGRITY } }).success).toBe(false);
        expect(parse({ assets: { 'hill.svg': 'sha384-abc' } }).success).toBe(false);
        expect(parse({ assets: { 'hill.svg': INTEGRITY.replace('=', '') } }).success).toBe(false);
    });

    it('素材・奥の層を使うワールドが古い版を名乗ると断る（古いサーバーに分かる形で断らせる）', () => {
        const withAsset = parse({ assets: { 'hill.svg': INTEGRITY } }, WORLD_API_VERSION_V1ALPHA1);
        expect(withAsset.success).toBe(false);
        expect(withAsset.error?.issues[0]?.path).toEqual(['apiVersion']);
        const backdrop = {
            initialEntities: [
                {
                    id: 'sky',
                    transform: { x: 0, y: 0 },
                    children: [
                        {
                            id: 'deep',
                            transform: { x: 0, y: 0 },
                            components: [{ type: 'sky:starry', overlay: 'backdrop' }],
                        },
                    ],
                    components: [],
                },
            ],
        };
        expect(parse(backdrop, WORLD_API_VERSION_V1ALPHA1).success).toBe(false);
        expect(parse(backdrop, V2).success).toBe(true);
    });

    it('新しい機能を使わないワールドは、どちらの版でも読む', () => {
        expect(parse({}, WORLD_API_VERSION_V1ALPHA1).success).toBe(true);
        expect(parse({}, V2).success).toBe(true);
    });

    it('知らない版は、新しい ubichill のワールドかもしれないと知らせる', () => {
        const result = parse({}, 'ubichill.com/v1alpha3');
        expect(result.error?.issues[0]?.message).toContain('知らない形式の版');
    });

    it('前後に空白のある参照も参照として確かめる（core:image の src は空白を除いてから確かめる）', () => {
        const spaced = parse({ initialEntities: [image('a', ' asset:hill.svg ')] });
        expect(spaced.success).toBe(false);
        expect(spaced.error?.issues[0]?.message).toContain('spec.assets にありません');
        expect(parse({ thumbnail: ' asset:hill.svg' }).success).toBe(false);
        expect(
            parse({ assets: { 'hill.svg': INTEGRITY }, initialEntities: [image('a', ' asset:hill.svg')] }).success,
        ).toBe(true);
    });
});

describe('worldApiVersionFor', () => {
    it('新しい機能を使うときだけ新しい版にする', () => {
        const plain = WorldDefinitionSchema.parse(raw({}, WORLD_API_VERSION_V1ALPHA1));
        expect(worldApiVersionFor(plain)).toBe(WORLD_API_VERSION_V1ALPHA1);
        const withAsset = WorldDefinitionSchema.parse(raw({ assets: { 'a.svg': INTEGRITY } }));
        expect(worldApiVersionFor(withAsset)).toBe(V2);
    });
});

describe('withInitialEntities', () => {
    const backdrop = {
        id: 'sky',
        transform: { x: 0, y: 0, z: 0, scale: 1, rotation: 0 },
        components: [{ type: 'sky:starry', data: {}, overlay: 'backdrop' as const }],
        tags: [],
        children: [],
    };

    it('奥の層の Entity を v1alpha1 のワールドに置くと v1alpha2 にし、検証に通る。外すと戻す', () => {
        const plain = WorldDefinitionSchema.parse(raw({}, WORLD_API_VERSION_V1ALPHA1));
        const placed = withInitialEntities(plain, [backdrop]);
        expect(placed.apiVersion).toBe(V2);
        expect(WorldDefinitionSchema.safeParse(placed).success).toBe(true);
        expect(WorldDefinitionSchema.safeParse({ ...placed, apiVersion: WORLD_API_VERSION_V1ALPHA1 }).success).toBe(
            false,
        );
        expect(withInitialEntities(placed, []).apiVersion).toBe(WORLD_API_VERSION_V1ALPHA1);
    });
});

describe('素材の URL', () => {
    it('ワールドの YAML の隣の <名前>.assets/ に置く', () => {
        expect(assetBaseOf('https://a.example/api/v1/authors/ubichill/worlds/default.yaml')).toBe(
            'https://a.example/api/v1/authors/ubichill/worlds/default.assets/',
        );
        expect(assetBaseOf('https://user.github.io/w/world.yml?x=1#y')).toBe('https://user.github.io/w/world.assets/');
        expect(assetBaseOf('https://a.example/w/room')).toBe('https://a.example/w/room.assets/');
    });

    it('GitHub の blob の URL（HTML のページ）は、YAML を読むのと同じ raw の URL の隣にする', () => {
        expect(assetBaseOf('https://github.com/o/r/blob/main/worlds/home.yaml')).toBe(
            'https://raw.githubusercontent.com/o/r/main/worlds/home.assets/',
        );
        const world = raw({ thumbnail: 'asset:thumbnail.png', assets: { 'thumbnail.png': INTEGRITY } });
        const blob = 'https://github.com/o/r/blob/main/worlds/home.yaml';
        const resolved = definitionToResolved(world, blob, { kind: WorldSourceKind.GitHub, url: blob });
        expect(resolved.url).toBe(blob);
        expect(resolved.thumbnail).toBe(
            'https://raw.githubusercontent.com/o/r/main/worlds/home.assets/thumbnail.png?v=47DEQpj8HBSa-_TI',
        );
    });

    it('パスの区切りごとにエンコードする（日本語の名前も読める URL にする）', () => {
        expect(assetUrlOf('https://a.example/w.yaml', 'よる/丘.svg')).toBe(
            `https://a.example/w.assets/${encodeURIComponent('よる')}/${encodeURIComponent('丘.svg')}`,
        );
    });

    it('読むと、サムネイル・背景・入れ子の画像が、読んだ URL の隣を指す', () => {
        const world = raw({
            thumbnail: 'asset:thumbnail.png',
            assets: { 'thumbnail.png': INTEGRITY, 'bg.webm': INTEGRITY, 'art/hill.svg': INTEGRITY },
            environment: { backgroundVideo: 'asset:bg.webm' },
            initialEntities: [image('a', 'https://cdn.example/x.webp', [image('b', 'asset:art/hill.svg')])],
        });
        const on = (url: string) => definitionToResolved(world, url, { kind: WorldSourceKind.Url, url });
        const a = on('https://a.example/api/v1/authors/ubichill/worlds/home.yaml');
        expect(a.thumbnail).toBe(
            'https://a.example/api/v1/authors/ubichill/worlds/home.assets/thumbnail.png?v=47DEQpj8HBSa-_TI',
        );
        expect(a.environment.backgroundVideo).toBe(
            'https://a.example/api/v1/authors/ubichill/worlds/home.assets/bg.webm?v=47DEQpj8HBSa-_TI',
        );
        expect(a.initialEntities[0]?.components[0]?.data.src).toBe('https://cdn.example/x.webp');
        expect(a.initialEntities[0]?.children[0]?.components[0]?.data.src).toBe(
            'https://a.example/api/v1/authors/ubichill/worlds/home.assets/art/hill.svg?v=47DEQpj8HBSa-_TI',
        );
        // 同じ定義でも、配るサーバーごとに自分の素材を指す
        const b = on('https://b.example/api/v1/authors/ubichill/worlds/home.yaml');
        expect(b.thumbnail).toBe(
            'https://b.example/api/v1/authors/ubichill/worlds/home.assets/thumbnail.png?v=47DEQpj8HBSa-_TI',
        );
    });

    it('中身から作った ?v= を付ける（同じパスの中身が変われば URL も変わり、CDN の cache に古い絵が残らない）', () => {
        const other = 'sha256-ew26f74S/CLEsP1/vZm56Jp/ILxzzdaKsQ8tC7L8YFM=';
        expect(assetUrlOf('https://a.example/w.yaml', 'hill.svg', INTEGRITY)).toBe(
            'https://a.example/w.assets/hill.svg?v=47DEQpj8HBSa-_TI',
        );
        expect(assetUrlOf('https://a.example/w.yaml', 'hill.svg', other)).toBe(
            'https://a.example/w.assets/hill.svg?v=ew26f74S_CLEsP1_',
        );
        // ハッシュが無い・読めないときは付けない
        expect(assetUrlOf('https://a.example/w.yaml', 'hill.svg')).toBe('https://a.example/w.assets/hill.svg');
        expect(assetUrlOf('https://a.example/w.yaml', 'hill.svg', 'sha384-x')).toBe(
            'https://a.example/w.assets/hill.svg',
        );
        expect(assetVersionOf(INTEGRITY)).toBe('47DEQpj8HBSa-_TI');
        expect(assetVersionOf('sha384-x')).toBeNull();
    });

    it('前後に空白のある参照も、読んだ URL の隣の素材にする', () => {
        const world = raw({
            thumbnail: ' asset:hill.svg',
            assets: { 'hill.svg': INTEGRITY },
            initialEntities: [image('a', 'asset:hill.svg ')],
        });
        const url = 'https://a.example/w.yaml';
        const resolved = definitionToResolved(world, url, { kind: WorldSourceKind.Url, url });
        expect(resolved.thumbnail).toBe('https://a.example/w.assets/hill.svg?v=47DEQpj8HBSa-_TI');
        expect(resolved.initialEntities[0]?.components[0]?.data.src).toBe(
            'https://a.example/w.assets/hill.svg?v=47DEQpj8HBSa-_TI',
        );
    });

    it('mod の data は src という名前でも参照として読まない', () => {
        const world = raw({
            initialEntities: [
                { id: 'm', transform: { x: 0, y: 0 }, components: [{ type: 'pen:pen', data: { src: 'asset:a.svg' } }] },
            ],
        });
        const parsed = WorldDefinitionSchema.parse(world);
        expect(assetRefUses(parsed.spec)).toEqual([]);
    });
});

describe('ドライブのハッシュと素材のハッシュ', () => {
    it('base64url と SRI の base64 を行き来する', () => {
        const integrity = integrityOfDriveHash(HASH);
        expect(integrity).toMatch(/^sha256-[A-Za-z0-9+/]{43}=$/);
        expect(driveHashOfIntegrity(integrity)).toBe(HASH);
        expect(driveHashOfIntegrity('sha384-abc')).toBeNull();
    });
});

describe('withDriveAssets', () => {
    const drivePath = `${HASH}.webp`;

    it('参照しているドライブの素材を spec.assets に書き、版を付け直す', () => {
        const def = WorldDefinitionSchema.parse(
            raw({
                assets: { [drivePath]: integrityOfDriveHash(HASH) },
                initialEntities: [image('a', `asset:${drivePath}`)],
            }),
        );
        const stripped = { ...def, apiVersion: WORLD_API_VERSION_V1ALPHA1, spec: { ...def.spec, assets: undefined } };
        const next = withDriveAssets(stripped as typeof def);
        expect(next.spec.assets).toEqual({ [drivePath]: integrityOfDriveHash(HASH) });
        expect(next.apiVersion).toBe(V2);
    });

    it('参照されなくなった素材を外し、素材が無くなれば版を戻す', () => {
        const def = WorldDefinitionSchema.parse(raw({ assets: { [drivePath]: integrityOfDriveHash(HASH) } }));
        const next = withDriveAssets(def);
        expect(next.spec).not.toHaveProperty('assets');
        expect(next.apiVersion).toBe(WORLD_API_VERSION_V1ALPHA1);
    });

    it('手で書いた素材（ドライブのファイル名でない）は、参照されている限り残す', () => {
        const def = WorldDefinitionSchema.parse(
            raw({ assets: { 'hill.svg': INTEGRITY }, initialEntities: [image('a', 'asset:hill.svg')] }),
        );
        expect(withDriveAssets(def).spec.assets).toEqual({ 'hill.svg': INTEGRITY });
    });

    it('変えるものが無ければ同じ値を返す（読み込んだだけで未保存にしない）', () => {
        // 素材が spec の途中にあり、参照の順（thumbnail が先）と違う並びで書かれたワールド（CLI はパスの順に書く）
        const loaded = WorldDefinitionSchema.parse({
            apiVersion: V2,
            kind: 'World',
            metadata: { name: 'home', version: '1.0.0' },
            spec: {
                displayName: 'Home',
                assets: { [drivePath]: integrityOfDriveHash(HASH), 'thumb.png': INTEGRITY },
                thumbnail: 'asset:thumb.png',
                initialEntities: [image('a', `asset:${drivePath}`)],
            },
        });
        const once = withDriveAssets(loaded);
        expect(once).toBe(loaded);
        expect(withDriveAssets(once)).toBe(once);
        const plain = WorldDefinitionSchema.parse(raw({}, WORLD_API_VERSION_V1ALPHA1));
        expect(withDriveAssets(plain)).toBe(plain);
    });

    it('変えるときも spec の中の assets の位置と今の並びを保ち、新しい素材だけ後ろに足す', () => {
        const other = `${'Z'.repeat(43)}.webp`;
        const parsed = WorldDefinitionSchema.parse({
            apiVersion: V2,
            kind: 'World',
            metadata: { name: 'home', version: '1.0.0' },
            spec: {
                displayName: 'Home',
                assets: { 'thumb.png': INTEGRITY, [other]: integrityOfDriveHash('Z'.repeat(43)) },
                thumbnail: 'asset:thumb.png',
                initialEntities: [image('b', `asset:${other}`), image('a', 'asset:thumb.png')],
            },
        });
        // エディタで素材を差し替えた直後（新しい素材はまだ spec.assets に無く、外した素材が残っている）
        const def = { ...parsed, spec: { ...parsed.spec, assets: { 'thumb.png': INTEGRITY, 'gone.png': INTEGRITY } } };
        const next = withDriveAssets(def);
        expect(Object.keys(next.spec)).toEqual(Object.keys(def.spec));
        expect(Object.keys(next.spec.assets ?? {})).toEqual(['thumb.png', other]);
        // もう一度通しても書き出しは変わらない
        expect(JSON.stringify(withDriveAssets(next))).toBe(JSON.stringify(next));
        expect(withDriveAssets(next)).toBe(next);
    });

    it('素材の無いワールドに素材を足すと、assets は spec の後ろに付く', () => {
        const def = WorldDefinitionSchema.parse(raw({}, WORLD_API_VERSION_V1ALPHA1));
        const { initialEntities } = WorldDefinitionSchema.parse(
            raw({
                assets: { [drivePath]: integrityOfDriveHash(HASH) },
                initialEntities: [image('a', `asset:${drivePath}`)],
            }),
        ).spec;
        const next = withDriveAssets({ ...def, spec: { ...def.spec, initialEntities } });
        expect(Object.keys(next.spec).at(-1)).toBe('assets');
        expect(next.apiVersion).toBe(V2);
    });
});

describe('hostedAssetProblems', () => {
    it('このサーバーに置くワールドは、ドライブのファイル名とハッシュが合う素材だけ', () => {
        const ok = { spec: { assets: { [`${HASH}.webp`]: integrityOfDriveHash(HASH) } } };
        expect(hostedAssetProblems(ok as never)).toEqual([]);
        const named = { spec: { assets: { 'hill.svg': INTEGRITY } } };
        expect(hostedAssetProblems(named as never)[0]).toContain('このサーバーに置けません');
        const mismatch = { spec: { assets: { [`${HASH}.webp`]: INTEGRITY } } };
        expect(hostedAssetProblems(mismatch as never)[0]).toContain('合いません');
    });
});
