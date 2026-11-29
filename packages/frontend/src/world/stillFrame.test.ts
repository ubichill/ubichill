import { describe, expect, it } from 'vitest';
import { mayAnimate } from './stillFrame';

describe('mayAnimate', () => {
    it('動くかもしれない形式（GIF・WebP・PNG・AVIF・拡張子なし）は止めたコマを作る', () => {
        for (const src of [
            'https://a.example/x.gif',
            'https://a.example/api/v1/assets/abc.webp',
            'https://a.example/x.PNG',
            'https://a.example/x.avif',
            'https://a.example/image',
            'https://a.example/dir.v2/image',
        ]) {
            expect(mayAnimate(src), src).toBe(true);
        }
    });

    it('動かない形式（SVG・JPEG）と URL でない値は作らない', () => {
        for (const src of [
            'https://a.example/hill.svg',
            'https://a.example/p.jpg',
            'https://a.example/p.jpeg?x=1',
            'not a url',
        ]) {
            expect(mayAnimate(src), src).toBe(false);
        }
    });

    it('拡張子はクエリではなくパスで見る', () => {
        expect(mayAnimate('https://a.example/hill.svg?v=abc.gif')).toBe(false);
        expect(mayAnimate('https://a.example/anim.gif?format=.svg')).toBe(true);
    });
});
