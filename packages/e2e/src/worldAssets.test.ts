import { describe, expect, it } from 'vitest';
import { sha256Base64Url } from './media.ts';
import {
    assetBaseOf,
    assetContentTypeOf,
    assetPathOf,
    assetVersionOf,
    driveFileOf,
    integrityOfDriveHash,
    mediaTypeOf,
    mediaUrlsOf,
    parseDriveAsset,
    type ServedMedia,
    servedMediaProblems,
    smokeWorldDefinition,
} from './worldAssets.ts';

const HASH = 'ab-_'.repeat(10).concat('xyz');
const BASE = 'https://pr-1.example/api/v1/authors/ubichill/worlds/default.assets/';

describe('assetBaseOf', () => {
    it.each([
        ['https://a.example/worlds/default.yaml', 'https://a.example/worlds/default.assets/'],
        ['https://a.example/worlds/default.YML?ref=main#x', 'https://a.example/worlds/default.assets/'],
        ['https://a.example/worlds/default', 'https://a.example/worlds/default.assets/'],
    ])('%s → %s', (url, base) => {
        expect(assetBaseOf(url)).toBe(base);
    });
});

describe('assetPathOf', () => {
    it('base の後ろのパスを、?v= を除き区切りごとに戻して返す', () => {
        expect(assetPathOf(`${BASE}hill.svg?v=abc`, BASE)).toBe('hill.svg');
        expect(assetPathOf(`${BASE}trees/%E6%9D%BE.svg`, BASE)).toBe('trees/松.svg');
    });

    it('base の外・base そのもの・似た名前の別のワールドは null', () => {
        expect(assetPathOf('https://cdn.example/hill.svg', BASE)).toBeNull();
        expect(assetPathOf(BASE, BASE)).toBeNull();
        expect(assetPathOf(`${BASE.replace('default.assets/', 'default.assets2/')}hill.svg`, BASE)).toBeNull();
    });
});

describe('assetVersionOf', () => {
    it('?v= を読む。無い・URL でなければ null', () => {
        expect(assetVersionOf(`${BASE}hill.svg?v=ew26f74S_CLEsP1_`)).toBe('ew26f74S_CLEsP1_');
        expect(assetVersionOf(`${BASE}hill.svg`)).toBeNull();
        expect(assetVersionOf('hill.svg?v=1')).toBeNull();
    });
});

describe('assetContentTypeOf', () => {
    it.each([
        ['hill.svg', 'image/svg+xml'],
        ['thumbnail.png', 'image/png'],
        ['a/b.webm', 'video/webm'],
    ])('%s → %s', (path, type) => {
        expect(assetContentTypeOf(path)).toBe(type);
    });

    it.each(['HILL.SVG', 'readme', 'x.yaml', 'x.constructor', 'x.__proto__', 'x.toString'])(
        '含められない拡張子（%s）は null',
        (path) => {
            expect(assetContentTypeOf(path)).toBeNull();
        },
    );
});

describe('mediaTypeOf', () => {
    it('charset を除いて小文字にする', () => {
        expect(mediaTypeOf('Image/SVG+XML; charset=utf-8')).toBe('image/svg+xml');
        expect(mediaTypeOf(null)).toBe('');
    });
});

describe('mediaUrlsOf', () => {
    it('サムネイル・背景・core:image の src（子も）を、重ねずに集める', () => {
        const world = {
            thumbnail: `${BASE}thumbnail.png`,
            environment: { backgroundImage: `${BASE}bg.webp`, backgroundVideo: '' },
            initialEntities: [
                { components: [{ type: 'core:image', data: { src: `${BASE}hill.svg` } }], children: [] },
                {
                    components: [{ type: 'pen:pen', data: { src: 'https://ignored.example/x.png' } }],
                    children: [
                        { components: [{ type: 'core:image', data: { src: `${BASE}hill.svg` } }] },
                        { components: [{ type: 'core:image', data: { src: 42 } }, { type: 'core:image' }] },
                    ],
                },
            ],
        };
        expect(mediaUrlsOf(world)).toEqual([`${BASE}thumbnail.png`, `${BASE}bg.webp`, `${BASE}hill.svg`]);
    });

    it.each([null, 'x', [], { initialEntities: 'x' }])('形の違う値（%j）は空', (value) => {
        expect(mediaUrlsOf(value)).toEqual([]);
    });
});

describe('integrityOfDriveHash', () => {
    it('base64url を base64 に戻して SRI にする', () => {
        const integrity = integrityOfDriveHash(HASH);
        expect(integrity).toMatch(/^sha256-[A-Za-z0-9+/]{43}=$/);
        expect(integrity).toBe(`sha256-${HASH.replaceAll('-', '+').replaceAll('_', '/')}=`);
    });
});

describe('driveFileOf', () => {
    it('形式から拡張子を決める', () => {
        expect(driveFileOf({ hash: HASH, contentType: 'image/webp' })).toBe(`${HASH}.webp`);
        expect(driveFileOf({ hash: HASH, contentType: 'video/webm' })).toBe(`${HASH}.webm`);
    });

    it('ドライブに置かない形式は投げる', () => {
        expect(() => driveFileOf({ hash: HASH, contentType: 'image/png' })).toThrow('image/png');
    });
});

describe('parseDriveAsset', () => {
    const body = {
        hash: HASH,
        url: `https://pr-1.example/api/v1/assets/${HASH}.webp`,
        contentType: 'image/webp',
        animated: false,
        width: 8,
        height: 8,
        bytes: 60,
        createdAt: '2026-11-29T00:00:00.000Z',
    };

    it('応答を読む', () => {
        expect(parseDriveAsset(body, 'image/webp')).toEqual({
            hash: HASH,
            url: body.url,
            contentType: 'image/webp',
            width: 8,
            height: 8,
            bytes: 60,
        });
    });

    it('欄が足りない・型が違えば投げる', () => {
        expect(() => parseDriveAsset({ ...body, width: '8' }, 'image/webp')).toThrow('width');
        expect(() => parseDriveAsset(null, 'image/webp')).toThrow('hash');
    });

    it('ハッシュの形が違えば投げる', () => {
        expect(() => parseDriveAsset({ ...body, hash: `${HASH}=` }, 'image/webp')).toThrow('base64url');
    });

    it('思った形式で置かれていなければ投げる（PNG のまま置かれた等）', () => {
        expect(() => parseDriveAsset(body, 'video/webm')).toThrow('video/webm として置かれるはずが image/webp');
    });

    it('url のファイル名がハッシュ・形式と合わなければ投げる', () => {
        expect(() => parseDriveAsset({ ...body, url: body.url.replace('.webp', '.png') }, 'image/webp')).toThrow(
            '.webp で終わりません',
        );
        expect(() =>
            parseDriveAsset(
                { ...body, url: `https://pr-1.example/api/v1/assets/${'B'.repeat(43)}.webp` },
                'image/webp',
            ),
        ).toThrow('で終わりません');
    });
});

describe('servedMediaProblems', () => {
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>');
    const served = (overrides: { status?: number; headers?: Record<string, string>; bytes?: Uint8Array } = {}) =>
        ({
            status: overrides.status ?? 200,
            headers: new Headers({
                'content-type': 'image/svg+xml; charset=utf-8',
                'x-content-type-options': 'nosniff',
                'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
                ...overrides.headers,
            }),
            bytes: overrides.bytes ?? svg,
        }) satisfies ServedMedia;
    const version = sha256Base64Url(svg).slice(0, 16);

    it('形式・頭・中身のハッシュが合えば空', () => {
        expect(servedMediaProblems(served(), { contentType: 'image/svg+xml', hashPrefix: version })).toEqual([]);
    });

    it('200 でなければ状態だけを言う（404 の JSON の頭まで並べない）', () => {
        expect(servedMediaProblems(served({ status: 404 }), { contentType: 'image/svg+xml' })).toEqual([
            '404 を返しました（200 のはず）',
        ]);
    });

    it('形式の違い・空の本文・nosniff の無い応答を全部並べる', () => {
        const problems = servedMediaProblems(
            served({ headers: { 'content-type': 'text/html', 'x-content-type-options': '' }, bytes: new Uint8Array() }),
            { contentType: 'image/svg+xml' },
        );
        expect(problems).toHaveLength(3);
        expect(problems[0]).toContain('text/html');
    });

    it.each(["default-src 'none'", "default-src 'none'; sandbox allow-scripts", "default-src 'none'; sandboxed"])(
        'CSP に素の sandbox が無ければ（%s）問題にする',
        (csp) => {
            expect(
                servedMediaProblems(served({ headers: { 'content-security-policy': csp } }), {
                    contentType: 'image/svg+xml',
                }),
            ).toEqual([expect.stringContaining('sandbox がありません')]);
        },
    );

    it('CSP の先頭の sandbox も認める', () => {
        expect(
            servedMediaProblems(served({ headers: { 'content-security-policy': "sandbox; default-src 'none'" } }), {
                contentType: 'image/svg+xml',
            }),
        ).toEqual([]);
    });

    it('中身のハッシュが ?v= と合わなければ、古い中身が残っていると言う', () => {
        const stale = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><g/></svg>');
        expect(
            servedMediaProblems(served({ bytes: stale }), { contentType: 'image/svg+xml', hashPrefix: version }),
        ).toEqual([expect.stringContaining('古い中身')]);
    });
});

describe('smokeWorldDefinition', () => {
    it('素材を参照する v1alpha2 の定義（サムネイルと core:image に同じ画像）', () => {
        const definition = smokeWorldDefinition({
            name: 'smoke-x',
            image: `${HASH}.webp`,
            video: `${HASH}.webm`,
            assets: { [`${HASH}.webp`]: 'sha256-a', [`${HASH}.webm`]: 'sha256-b' },
        });
        expect(definition.apiVersion).toBe('ubichill.com/v1alpha2');
        expect(definition.spec.thumbnail).toBe(`asset:${HASH}.webp`);
        expect(definition.spec.environment.backgroundVideo).toBe(`asset:${HASH}.webm`);
        expect(definition.spec.initialEntities[0]?.components[0]?.data.src).toBe(`asset:${HASH}.webp`);
        expect(mediaUrlsOf(definition.spec)).toEqual([`asset:${HASH}.webp`, `asset:${HASH}.webm`]);
    });

    it('動画が無ければ背景は色だけ', () => {
        const definition = smokeWorldDefinition({ name: 'smoke-x', image: 'hill.svg', assets: {} });
        expect('backgroundVideo' in definition.spec.environment).toBe(false);
    });
});
