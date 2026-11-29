import { describe, expect, it } from 'vitest';
import { clampCanvasSide, clampCanvasSize, isSurfaceCanvas, markSurfaceCanvas, toGlSizei } from './surfaceCanvasLimit';

const LIMITS = { maxDimension: 8192, maxPixels: 3840 * 2160 };

describe('clampCanvasSide', () => {
    it('上限の中ならそのまま、1 辺の上限を超えれば上限にする', () => {
        expect(clampCanvasSide(1920, 1080, LIMITS)).toBe(1920);
        expect(clampCanvasSide(100_000, 1, LIMITS)).toBe(8192);
    });

    it('もう一方の辺との積が画素数の上限を超える分だけ切り詰める', () => {
        expect(clampCanvasSide(4096, 4096, LIMITS)).toBe(2025);
        expect(clampCanvasSide(4096, 4096, LIMITS) * 4096).toBeLessThanOrEqual(LIMITS.maxPixels);
    });

    it('もう一方の辺が 0 でも 1 辺の上限で止める（0 で割って無限にしない）', () => {
        expect(clampCanvasSide(100_000, 0, LIMITS)).toBe(8192);
    });

    it('もう一方の辺が画素数の上限より大きくても、1 画素は残す', () => {
        expect(clampCanvasSide(10, LIMITS.maxPixels * 2, LIMITS)).toBe(1);
    });

    it('縮めるのはいつでもできる', () => {
        expect(clampCanvasSide(0, 8192, LIMITS)).toBe(0);
        expect(clampCanvasSide(1, 8192, LIMITS)).toBe(1);
    });
});

describe('clampCanvasSize', () => {
    it('上限の中ならそのまま返す', () => {
        expect(clampCanvasSize({ width: 3840, height: 2160 }, LIMITS)).toEqual({ width: 3840, height: 2160 });
        expect(clampCanvasSize({ width: 0, height: 100_000 }, LIMITS)).toEqual({ width: 0, height: 8192 });
    });

    it('画素数が超えれば縦横比を保って縮め、結果は書く順に左右されない', () => {
        expect(clampCanvasSize({ width: 4096, height: 4096 }, LIMITS)).toEqual({ width: 2880, height: 2880 });
        const wide = clampCanvasSize({ width: 8000, height: 2000 }, LIMITS);
        expect(wide.width * wide.height).toBeLessThanOrEqual(LIMITS.maxPixels);
        expect(wide.width / wide.height).toBeCloseTo(4, 2);
    });

    it('1 辺の上限を先に効かせてから画素数を見る', () => {
        const size = clampCanvasSize({ width: 100_000, height: 2000 }, LIMITS);
        expect(size.width).toBeLessThanOrEqual(8192);
        expect(size.width * size.height).toBeLessThanOrEqual(LIMITS.maxPixels);
        expect(size.width / size.height).toBeCloseTo(8192 / 2000, 1);
    });

    it('ひどく細長くても、どちらの辺も 0 にしない', () => {
        const size = clampCanvasSize({ width: 8192, height: 8192 }, { maxDimension: 8192, maxPixels: 100 });
        expect(size.width).toBeGreaterThanOrEqual(1);
        expect(size.height).toBeGreaterThanOrEqual(1);
        expect(size.width * size.height).toBeLessThanOrEqual(100);
    });
});

describe('toGlSizei', () => {
    it('WebIDL の long と同じく、2^32 で回り込み・小数を切り捨て・数でなければ 0', () => {
        expect(toGlSizei(2 ** 32 + 100_000)).toBe(100_000);
        expect(toGlSizei(-(2 ** 32) + 100_000)).toBe(100_000);
        expect(toGlSizei(2 ** 31)).toBe(-(2 ** 31));
        expect(toGlSizei(640.9)).toBe(640);
        expect(toGlSizei('360')).toBe(360);
        expect(toGlSizei(Number.NaN)).toBe(0);
        expect(toGlSizei(Number.POSITIVE_INFINITY)).toBe(0);
    });
});

describe('markSurfaceCanvas', () => {
    it('覚えたものだけを描く面の canvas とみなす', () => {
        const surface = {};
        markSurfaceCanvas(surface);
        expect(isSurfaceCanvas(surface)).toBe(true);
        expect(isSurfaceCanvas({})).toBe(false);
        expect(isSurfaceCanvas(null)).toBe(false);
        expect(isSurfaceCanvas(undefined)).toBe(false);
    });
});
