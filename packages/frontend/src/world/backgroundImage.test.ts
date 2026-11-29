import { describe, expect, it } from 'vitest';
import { backgroundImageStyle } from './backgroundImage';

describe('backgroundImageStyle', () => {
    it('既定は広さいっぱいに広げ、tile なら並べる', () => {
        expect(backgroundImageStyle({ backgroundImage: 'https://ubi.example/a.webp' })).toMatchObject({
            backgroundImage: 'url("https://ubi.example/a.webp")',
            backgroundSize: 'cover',
        });
        expect(
            backgroundImageStyle({ backgroundImage: 'https://ubi.example/a.webp', backgroundImageFit: 'tile' }),
        ).toMatchObject({ backgroundRepeat: 'repeat' });
    });

    it('CSS の値を抜け出せない', () => {
        const style = backgroundImageStyle({ backgroundImage: 'https://ubi.example/a"); color: red; ("x' });
        expect(style?.backgroundImage).toBe('url("https://ubi.example/a%22);%20color:%20red;%20(%22x")');
        expect(backgroundImageStyle({ backgroundImage: 'javascript:alert(1)' })).toBeNull();
        expect(backgroundImageStyle({ backgroundImage: 'not a url' })).toBeNull();
        expect(backgroundImageStyle({})).toBeNull();
    });
});

describe('backgroundImageStyle の止めたコマ', () => {
    const environment = { backgroundImage: 'https://a.example/anim.gif', backgroundImageFit: 'cover' as const };

    it('このページが作った blob: の URL だけを止めたコマとして使う', () => {
        expect(backgroundImageStyle(environment, 'blob:https://ubi.example/1234')?.backgroundImage).toBe(
            'url("blob:https://ubi.example/1234")',
        );
    });

    it('blob: でない値・壊れた値は使わず、元の画像を出す', () => {
        for (const still of ['https://evil.example/x.gif', 'javascript:alert(1)', 'blob:', null, undefined]) {
            expect(backgroundImageStyle(environment, still)?.backgroundImage, String(still)).toBe(
                'url("https://a.example/anim.gif")',
            );
        }
    });

    it('元の画像が無ければ、止めたコマがあっても描かない', () => {
        expect(backgroundImageStyle({ backgroundImage: undefined }, 'blob:https://ubi.example/1')).toBeNull();
    });
});
