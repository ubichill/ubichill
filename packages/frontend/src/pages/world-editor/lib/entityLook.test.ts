import type { InitialEntity } from '@ubichill/shared';
import { describe, expect, it } from 'vitest';
import { CORE_ENTITY_KINDS } from './entityKinds';
import {
    describeEntity,
    ENTITY_LOOK_SIZE,
    firstGlyph,
    fitBox,
    type ImageResolver,
    isElongated,
    type KindLookup,
    luminance,
    summarizeEntity,
} from './entityLook';

const kinds = new Map<string, ReturnType<KindLookup>>([
    ...CORE_ENTITY_KINDS.map((k) => [k.kind, k] as const),
    [
        'pen:pen',
        {
            category: 'visual',
            displayName: 'ペン',
            thumbnail: { url: '/pen.svg', integrity: 'sha256-x', type: 'image/svg+xml' },
        },
    ],
    ['danmaku:enemy', { category: 'data', displayName: undefined, thumbnail: undefined }],
]);
const lookup: KindLookup = (type) => kinds.get(type);
// ドライブの画像と外の URL だけ描ける。リポジトリのワールドの素材（asset:hill.svg）は描けない
const resolveImage: ImageResolver = (value) =>
    value.startsWith('https://') ? value : value === 'asset:abc.webp' ? 'https://h/api/v1/assets/abc.webp' : null;

const entity = (
    components: { type: string; data?: Record<string, unknown>; transform?: { w?: number; h?: number } }[],
    extra: Partial<InitialEntity> = {},
): InitialEntity => ({
    id: 'e',
    tags: [],
    children: [],
    transform: { x: 0, y: 0, z: 0, w: 200, h: 100, scale: 1, rotation: 0 },
    components: components.map((c) => ({ data: {}, ...c })),
    ...extra,
});

const summary = (e: InitialEntity) => summarizeEntity(e, lookup, resolveImage);

describe('summarizeEntity', () => {
    it('イメージは画像を出す。ドライブの参照は URL に、描けない参照・空の画像は画像の部品の絵（src なし）', () => {
        expect(summary(entity([{ type: 'core:image', data: { src: 'https://x/a.png' } }])).look).toEqual({
            kind: 'image',
            src: 'https://x/a.png',
            crop: false,
        });
        expect(summary(entity([{ type: 'core:image', data: { src: 'asset:abc.webp' } }])).look).toMatchObject({
            kind: 'image',
            src: 'https://h/api/v1/assets/abc.webp',
        });
        expect(summary(entity([{ type: 'core:image', data: { src: 'asset:hill.svg' } }])).look).toMatchObject({
            kind: 'image',
            src: null,
        });
        expect(summary(entity([{ type: 'core:image', data: {} }])).look).toMatchObject({ kind: 'image', src: null });
    });

    it('とても細長い箱の画像（遠景の山・地面）は真ん中を切り出す。Component の transform の大きさで決める', () => {
        const wide = { x: 0, y: 0, z: 0, w: 2400, h: 420, scale: 1, rotation: 0 };
        const image = { type: 'core:image', data: { src: 'https://x/m.svg' } };
        expect(summary(entity([image], { transform: wide })).look).toMatchObject({ crop: true });
        expect(summary(entity([{ ...image, transform: { w: 100, h: 400 } }])).look).toMatchObject({ crop: true });
        // ちょうど 3 倍までは全体を縮めて見せる
        expect(summary(entity([{ ...image, transform: { w: 300, h: 100 } }])).look).toMatchObject({ crop: false });
    });

    it('フィードを指したイメージ・崩れた data のイメージは、決まった画像が無いので部品の絵にする', () => {
        for (const data of [{ src: 'https://x/a.png', source: 'lively' }, { src: 'javascript:alert(1)' }, { fit: 9 }]) {
            expect(summary(entity([{ type: 'core:image', data }])).look).toMatchObject({
                kind: 'part',
                type: 'core:image',
                category: 'visual',
            });
        }
    });

    it('テキストは最初の見える 1 文字を文字の色で出し、明るい文字は暗い地に置く', () => {
        expect(
            summary(entity([{ type: 'core:text', data: { text: '  Esc でランチパッド', color: '#f3dcb8' } }])).look,
        ).toEqual({ kind: 'text', glyph: 'E', color: '#f3dcb8', onDark: true });
        // 色を書かなければ部屋と同じ既定の色（紺）で、明るい地
        expect(summary(entity([{ type: 'core:text', data: { text: 'ようこそ' } }])).look).toEqual({
            kind: 'text',
            glyph: 'よ',
            color: '#1b2a44',
            onDark: false,
        });
    });

    it('差し込みだけ・空白だけのテキストは文字が決まらないので部品の絵', () => {
        for (const text of ['{worldName}', ' \n ', '']) {
            expect(summary(entity([{ type: 'core:text', data: { text } }])).look).toMatchObject({
                kind: 'part',
                type: 'core:text',
            });
        }
    });

    it('UI は塗り・枠線・角丸の四角を、縦横比を保って縮める（細長いボタンも細くなりすぎない）', () => {
        const look = summary(
            entity([{ type: 'core:ui', data: { fill: '#f3dcb8', radius: 20, text: '押す' } }], {
                transform: { x: 0, y: 0, z: 0, w: 240, h: 40, scale: 1, rotation: 0 },
            }),
        ).look;
        expect(look).toEqual({
            kind: 'box',
            fill: '#f3dcb8',
            border: null,
            width: ENTITY_LOOK_SIZE,
            height: 8,
            radius: 2,
        });
    });

    it('UI の角丸は四角の短い辺の半分まで（丸いボタンが崩れない）', () => {
        const look = summary(entity([{ type: 'core:ui', data: { fill: '#ffffff', radius: 200 } }])).look;
        expect(look).toMatchObject({ kind: 'box', width: 20, height: 10, radius: 5 });
    });

    it('UI の大きさは、Component の transform が Entity の transform より先', () => {
        const look = summary(
            entity([{ type: 'core:ui', data: { border: '#000000' }, transform: { w: 50, h: 100 } }]),
        ).look;
        expect(look).toMatchObject({ kind: 'box', fill: null, border: '#000000', width: 10, height: 20 });
    });

    it('塗りも枠線も無い（枠線の太さ 0 も）UI は文字だけが見えるので文字、文字も無ければ部品の絵', () => {
        expect(
            summary(entity([{ type: 'core:ui', data: { border: '#000000', borderWidth: 0, text: 'abc' } }])).look,
        ).toMatchObject({ kind: 'text', glyph: 'a' });
        expect(summary(entity([{ type: 'core:ui', data: {} }])).look).toMatchObject({ kind: 'part', type: 'core:ui' });
    });

    it('見た目の部品があれば、並びで先にあるスクリプト・データより見た目を出す', () => {
        const result = summary(
            entity([
                { type: 'core:portal', data: {} },
                { type: 'core:feed', data: {} },
                { type: 'core:image', data: { src: 'https://x/a.png' } },
            ]),
        );
        expect(result.category).toBe('visual');
        expect(result.look).toEqual({ kind: 'image', src: 'https://x/a.png', crop: false });
        expect(result.parts).toEqual(['ポータル', 'フィード', 'イメージ']);
    });

    it('見た目が無ければスクリプト、それも無ければデータの、最初の部品の絵', () => {
        expect(summary(entity([{ type: 'core:feed' }, { type: 'core:warp' }]))).toMatchObject({
            category: 'script',
            look: { kind: 'part', type: 'core:warp', category: 'script' },
        });
        expect(summary(entity([{ type: 'core:spawn' }, { type: 'core:collider' }]))).toMatchObject({
            category: 'data',
            look: { kind: 'part', type: 'core:spawn', category: 'data' },
        });
    });

    it('mod の見た目の部品は、mod の画像を部品の絵として出す', () => {
        expect(summary(entity([{ type: 'pen:pen' }])).look).toEqual({
            kind: 'part',
            type: 'pen:pen',
            category: 'visual',
            thumbnail: { url: '/pen.svg', integrity: 'sha256-x', type: 'image/svg+xml' },
        });
    });

    it('読み込めない mod の部品しか無ければ、種類なしでその部品の絵。分かる部品があればそちらを出す', () => {
        expect(summary(entity([{ type: 'gone:thing' }]))).toMatchObject({
            category: null,
            look: { kind: 'part', type: 'gone:thing', category: null },
            parts: ['gone:thing'],
        });
        expect(summary(entity([{ type: 'gone:thing' }, { type: 'danmaku:enemy' }]))).toMatchObject({
            category: 'data',
            look: { kind: 'part', type: 'danmaku:enemy' },
            parts: ['gone:thing', 'danmaku:enemy'],
        });
    });

    it('部品が無ければ、子があればまとめる Entity、無ければ空', () => {
        expect(summary(entity([], { children: [entity([])] })).look).toEqual({ kind: 'group' });
        expect(summary(entity([])).look).toEqual({ kind: 'empty' });
    });
});

describe('describeEntity', () => {
    it('部品の名前を並べ、プレハブなら先頭に書く', () => {
        const s = summary(entity([{ type: 'core:ui', data: { fill: '#ffffff' } }, { type: 'core:portal' }]));
        expect(describeEntity(s, false)).toBe('UI・ポータル');
        expect(describeEntity(s, true)).toBe('プレハブ・UI・ポータル');
        expect(describeEntity(summary(entity([])), false)).toBe('部品なし');
    });
});

describe('firstGlyph', () => {
    it('絵文字・結合文字を割らずに 1 文字目を取る', () => {
        expect(firstGlyph('𠮷野家')).toBe('𠮷');
        expect(firstGlyph('{people} 人')).toBe('人');
        // 知らない差し込みの形（記号入り）は文字として残す
        expect(firstGlyph('{a-b}')).toBe('{');
    });
});

describe('luminance', () => {
    it('白は明るく黒は暗い。読めない色は暗い扱い（明るい地に置く）', () => {
        expect(luminance('#ffffff')).toBeCloseTo(1);
        expect(luminance('#000000')).toBe(0);
        expect(luminance('#FFFFFF')).toBeCloseTo(1);
        expect(luminance('white')).toBe(0);
        expect(luminance('#fff')).toBe(0);
    });
});

describe('isElongated', () => {
    it('大きさの分からない箱（0・負・無限）は細長くない', () => {
        expect(isElongated(0, 10)).toBe(false);
        expect(isElongated(-400, 10)).toBe(false);
        expect(isElongated(Number.POSITIVE_INFINITY, 10)).toBe(false);
        expect(isElongated(31, 10)).toBe(true);
    });
});

describe('fitBox', () => {
    it('0・負・無限の大きさは正方形として収める', () => {
        expect(fitBox(0, 0)).toMatchObject({ width: 20, height: 20 });
        expect(fitBox(-5, 10)).toMatchObject({ width: 8, height: 20 });
        expect(fitBox(Number.POSITIVE_INFINITY, 10)).toMatchObject({ width: 8, height: 20 });
    });
});
