import { describe, expect, it } from 'vitest';
import { isAssetUrl, isRelativeAssetUrl, resolveAssetUrl } from './assetUrl';
import { ImageDataSchema } from './image/schema';

const WORLD = 'https://a.example/api/v1/authors/ubichill/worlds/default.yaml';

describe('isAssetUrl', () => {
    it('http(s) の URL と、/・./・../ で始まる相対 URL を受ける', () => {
        expect(isAssetUrl('https://cdn.example/a.webp')).toBe(true);
        expect(isAssetUrl('http://localhost:3000/a.png')).toBe(true);
        expect(isAssetUrl('/world-assets/home/hill.svg')).toBe(true);
        expect(isAssetUrl('./hill.svg')).toBe(true);
        expect(isAssetUrl('../shared/hill.svg')).toBe(true);
        expect(isAssetUrl('/a.svg?v=2#x')).toBe(true);
    });

    it('裸の名前は https:// の書き忘れと見分けられないので断る', () => {
        expect(isAssetUrl('hill.svg')).toBe(false);
        expect(isAssetUrl('cdn.example/a.webp')).toBe(false);
    });

    it('http(s) でないスキームは断る', () => {
        expect(isAssetUrl('javascript:alert(1)')).toBe(false);
        expect(isAssetUrl('data:image/svg+xml,<svg/>')).toBe(false);
        expect(isAssetUrl('file:///etc/passwd')).toBe(false);
        expect(isAssetUrl('ftp://a.example/a.png')).toBe(false);
    });

    it('相対に見せて別のサーバーへ抜ける書き方は断る', () => {
        // スキームを省いた URL（別のサーバー）
        expect(isRelativeAssetUrl('//evil.example/a.png')).toBe(false);
        // URL の読み取りはタブ・改行を消し、\ を / と読むので、// と同じになる
        expect(isRelativeAssetUrl('/\t/evil.example/a.png')).toBe(false);
        expect(isRelativeAssetUrl('/\n/evil.example/a.png')).toBe(false);
        expect(isRelativeAssetUrl('/\\evil.example/a.png')).toBe(false);
        expect(isRelativeAssetUrl('.\\evil.png')).toBe(false);
        // 前に空白を置いても先頭の判定をすり抜けない
        expect(isRelativeAssetUrl(' //evil.example/a.png')).toBe(false);
    });

    it('../ を重ねてもオリジンの外には出ない（パスの頭で止まる）', () => {
        expect(isRelativeAssetUrl('../../../../a.png')).toBe(true);
        expect(resolveAssetUrl('../../../../../../a.png', WORLD)).toBe('https://a.example/a.png');
    });

    it('エンコードした / はパスの文字のまま（別のサーバーにならない）', () => {
        expect(resolveAssetUrl('/%2F%2Fevil.example/a.png', WORLD)).toBe('https://a.example/%2F%2Fevil.example/a.png');
    });
});

describe('resolveAssetUrl', () => {
    it('ワールドの URL を基準にする（/ はサーバーの直下、./ はワールドのファイルの隣）', () => {
        expect(resolveAssetUrl('/world-assets/home/hill.svg', WORLD)).toBe(
            'https://a.example/world-assets/home/hill.svg',
        );
        expect(resolveAssetUrl('./hill.svg', 'https://user.github.io/my-world/world.yaml')).toBe(
            'https://user.github.io/my-world/hill.svg',
        );
        expect(resolveAssetUrl('../art/hill.svg', 'https://user.github.io/my-world/world.yaml')).toBe(
            'https://user.github.io/art/hill.svg',
        );
    });

    it('http(s) の URL と空の値はそのまま', () => {
        expect(resolveAssetUrl('https://cdn.example/a.webp', WORLD)).toBe('https://cdn.example/a.webp');
        expect(resolveAssetUrl('', WORLD)).toBe('');
    });

    it('基準が http(s) でない（手元のファイルから作る）ときは相対のまま', () => {
        expect(resolveAssetUrl('./hill.svg', 'file:///home/me/world.yaml')).toBe('./hill.svg');
        expect(resolveAssetUrl('./hill.svg', 'not a url')).toBe('./hill.svg');
    });

    it('素材の URL として書けない値は解決しない', () => {
        expect(resolveAssetUrl('//evil.example/a.png', WORLD)).toBe('//evil.example/a.png');
        expect(resolveAssetUrl('hill.svg', WORLD)).toBe('hill.svg');
    });
});

describe('core:image の src', () => {
    it('相対 URL を受け、裸の名前と別のサーバーへ抜ける書き方は断る', () => {
        expect(ImageDataSchema.safeParse({ src: '/world-assets/home/hill.svg' }).success).toBe(true);
        expect(ImageDataSchema.safeParse({ src: 'hill.svg' }).success).toBe(false);
        expect(ImageDataSchema.safeParse({ src: '//evil.example/a.png' }).success).toBe(false);
    });
});
