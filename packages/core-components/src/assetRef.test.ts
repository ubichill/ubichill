import { describe, expect, it } from 'vitest';
import { assetKindOf, assetRefPath, assetTypeOf, isAssetPath, isAssetRef } from './assetRef';
import { ImageDataSchema } from './image/schema';

describe('isAssetPath', () => {
    it('区切りが / のパスで、含められる拡張子のものを受ける', () => {
        expect(isAssetPath('hill.svg')).toBe(true);
        expect(isAssetPath('home/night/hill.webp')).toBe(true);
        expect(isAssetPath('rain-loop_02.mp4')).toBe(true);
    });

    it('上の階層・絶対パス・空の区切りは断る（<名前>.assets/ の外に出さない）', () => {
        for (const path of ['../hill.svg', 'a/../../hill.svg', './hill.svg', '/hill.svg', 'a//hill.svg', 'a/']) {
            expect(isAssetPath(path), path).toBe(false);
        }
    });

    it('URL で別の意味になる文字（\\ ? # : % 空白・制御文字）は断る', () => {
        for (const path of [
            'a\\hill.svg',
            'hill.svg?x=1',
            'hill.svg#a',
            'https://evil.example/a.svg',
            '%2e%2e/hill.svg',
            'my hill.svg',
            'hill\t.svg',
            'hill\u0000.svg',
        ]) {
            expect(isAssetPath(path), JSON.stringify(path)).toBe(false);
        }
    });

    it('知らない拡張子・大文字の拡張子・拡張子なしは断る', () => {
        for (const path of ['index.html', 'run.js', 'hill.SVG', 'hill.jpeg', 'hill', 'hill.']) {
            expect(isAssetPath(path), path).toBe(false);
        }
    });

    it('長すぎるパスは断る', () => {
        expect(isAssetPath(`${'a'.repeat(196)}.svg`)).toBe(true);
        expect(isAssetPath(`${'a'.repeat(197)}.svg`)).toBe(false);
    });
});

describe('素材の種類', () => {
    it('拡張子から形式と種類（画像・動画）が決まる', () => {
        expect(assetTypeOf('a/hill.svg')).toBe('image/svg+xml');
        expect(assetTypeOf('photo.jpg')).toBe('image/jpeg');
        expect(assetKindOf('bg.webm')).toBe('video');
        expect(assetKindOf('bg.mp4')).toBe('video');
        expect(assetKindOf('hill.avif')).toBe('image');
        expect(assetKindOf('hill.txt')).toBeNull();
    });
});

describe('assetRefPath', () => {
    it('asset: の後ろのパスを返す', () => {
        expect(assetRefPath('asset:home/hill.svg')).toBe('home/hill.svg');
        expect(isAssetRef('asset:bg.mp4')).toBe(true);
    });

    it('参照でない値・書けないパスは null', () => {
        expect(assetRefPath('https://example.com/a.svg')).toBeNull();
        expect(assetRefPath('asset:../a.svg')).toBeNull();
        expect(assetRefPath('asset:')).toBeNull();
        expect(assetRefPath('Asset:a.svg')).toBeNull();
        expect(assetRefPath(' asset:a.svg')).toBeNull();
    });
});

describe('core:image の src', () => {
    it('ワールドに含めた画像を受け、動画・書けないパスは断る', () => {
        expect(ImageDataSchema.safeParse({ src: 'asset:home/hill.svg' }).success).toBe(true);
        expect(ImageDataSchema.safeParse({ src: 'asset:bg.mp4' }).success).toBe(false);
        expect(ImageDataSchema.safeParse({ src: 'asset:../hill.svg' }).success).toBe(false);
        expect(ImageDataSchema.safeParse({ src: '/hill.svg' }).success).toBe(false);
    });
});
