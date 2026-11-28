import { describe, expect, it } from 'vitest';
import {
    WORLD_ASSET_FORMATS,
    WORLD_ASSET_REFERENCE_PATTERN,
    type WorldAssetContentType,
    worldAssetFileOf,
    worldAssetHashOf,
    worldAssetMediaOf,
    worldAssetPath,
} from './assets';

const referencedHashes = (text: string) =>
    [...text.matchAll(new RegExp(WORLD_ASSET_REFERENCE_PATTERN, 'g'))].map((match) => match[1]);

// base64url の記号（- と _）を含み、前後に英数字が続く
const HASH = 'Ab-_0123456789abcdefghijklmnopqrstuvwxyzABC';
const CONTENT_TYPES = Object.values(WORLD_ASSET_FORMATS) as WorldAssetContentType[];

describe('WORLD_ASSET_REFERENCE_PATTERN', () => {
    it.each(CONTENT_TYPES)(
        '配信する URL の形（%s）から、ハッシュをそのまま取り出す（掃除が使われている素材を消さない）',
        (type) => {
            expect(HASH).toHaveLength(43);
            const file = worldAssetPath(HASH, type).split('/').at(-1) ?? '';
            expect(worldAssetFileOf(file)).toEqual({ hash: HASH, contentType: type });
            expect(worldAssetHashOf(file)).toBe(HASH);
            for (const url of [
                `https://ubi.example${worldAssetPath(HASH, type)}`,
                worldAssetPath(HASH, type),
                `https://other.example${worldAssetPath(HASH, type)}?v=2`,
                `https://proxy.example/?u=${encodeURIComponent(`https://ubi.example${worldAssetPath(HASH, type)}`)}`,
            ]) {
                expect(referencedHashes(url)).toEqual([HASH]);
            }
        },
    );

    it('定義の JSON の中から全部拾う（同じ文字列に種類の違う素材が並んでも）', () => {
        const other = HASH.split('').reverse().join('');
        const definition = JSON.stringify({
            metadata: { thumbnail: `https://ubi.example${worldAssetPath(HASH, 'image/webp')}` },
            spec: { environment: { backgroundVideo: worldAssetPath(other, 'video/webm') } },
            entities: [
                {
                    components: [
                        {
                            data: {
                                text: `${worldAssetPath(HASH, 'video/mp4')}${worldAssetPath(other, 'image/webp')}`,
                            },
                        },
                    ],
                },
            ],
        });
        expect(referencedHashes(definition)).toEqual([HASH, other, HASH, other]);
    });

    it('知っている拡張子が続かないハッシュは素材を指していない（その URL では配れない）', () => {
        expect(referencedHashes(`/api/v1/assets/${HASH}`)).toEqual([]);
        expect(referencedHashes(`${HASH}.png`)).toEqual([]);
        expect(referencedHashes(`${HASH}.mov`)).toEqual([]);
        expect(referencedHashes(`${HASH}.web`)).toEqual([]);
        expect(referencedHashes(`${HASH}.MP4`)).toEqual([]);
        expect(referencedHashes(`${HASH.slice(1)}.webp`)).toEqual([]);
        expect(referencedHashes(`${HASH.slice(1)}.mp4`)).toEqual([]);
    });
});

describe('worldAssetFileOf', () => {
    it('形の違う名前は null（パスの細工・大文字・ほかの拡張子・余計な文字）', () => {
        for (const file of [
            `${HASH}.png`,
            `${HASH}.MP4`,
            `${HASH}.webp.mp4x`,
            `${HASH}.mp4/`,
            `../${HASH}.mp4`,
            `${HASH}`,
            `${HASH.slice(1)}.webm`,
            `${HASH}x.webm`,
            `${HASH}.constructor`,
            `${HASH}.toString`,
            '',
        ]) {
            expect(worldAssetFileOf(file)).toBeNull();
            expect(worldAssetHashOf(file)).toBeNull();
        }
    });
});

describe('worldAssetMediaOf', () => {
    it('動画の形式だけを動画にする', () => {
        expect(worldAssetMediaOf('image/webp')).toBe('image');
        expect(worldAssetMediaOf('video/mp4')).toBe('video');
        expect(worldAssetMediaOf('video/webm')).toBe('video');
    });
});
