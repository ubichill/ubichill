import { SURFACE_LIMITS } from '@ubichill/shared';
import { describe, expect, it } from 'vitest';
import { computeSurfaceSize } from './surfaceSize';

describe('computeSurfaceSize', () => {
    it('箱の大きさ × devicePixelRatio', () => {
        expect(computeSurfaceSize({ cssWidth: 400, cssHeight: 300, devicePixelRatio: 2 })).toEqual({
            width: 800,
            height: 600,
            cssWidth: 400,
            cssHeight: 300,
        });
    });

    it('比は 2 まで（3 倍の端末でも 2 倍で描く）', () => {
        expect(computeSurfaceSize({ cssWidth: 390, cssHeight: 844, devicePixelRatio: 3 })).toMatchObject({
            width: 780,
            height: 1688,
        });
    });

    it('比を下げていなければ、ブラウザが数えたちょうどの画素を使う', () => {
        const size = computeSurfaceSize({
            cssWidth: 100.5,
            cssHeight: 50.25,
            devicePixelRatio: 1.5,
            devicePixelWidth: 151,
            devicePixelHeight: 75,
        });
        expect(size).toMatchObject({ width: 151, height: 75 });
    });

    it('ちょうどの画素が CSS × 比と食い違うときは信じない（倍率の変更中・エミュレーション）', () => {
        const size = computeSurfaceSize({
            cssWidth: 1440,
            cssHeight: 900,
            devicePixelRatio: 2,
            devicePixelWidth: 1440,
            devicePixelHeight: 900,
        });
        expect(size).toMatchObject({ width: 2880, height: 1800 });
    });

    it('比を下げたときは、ちょうどの画素（3 倍で数えた値）を使わない', () => {
        const size = computeSurfaceSize({
            cssWidth: 100,
            cssHeight: 100,
            devicePixelRatio: 3,
            devicePixelWidth: 300,
            devicePixelHeight: 300,
        });
        expect(size).toMatchObject({ width: 200, height: 200 });
    });

    it('5K の画面いっぱいでも画素数は 4K 相当まで落とし、縦横の比は保つ', () => {
        const size = computeSurfaceSize({ cssWidth: 2560, cssHeight: 1440, devicePixelRatio: 2 });
        expect(size.width * size.height).toBeLessThanOrEqual(SURFACE_LIMITS.maxPixels);
        expect(size.width / size.height).toBeCloseTo(16 / 9, 2);
        expect(size.width).toBeGreaterThan(3800);
    });

    it('細長い箱は 1 辺の上限で止める', () => {
        const size = computeSurfaceSize({ cssWidth: 20_000, cssHeight: 10, devicePixelRatio: 1 });
        expect(size.width).toBeLessThanOrEqual(SURFACE_LIMITS.maxDimension);
        expect(size.height).toBeGreaterThanOrEqual(1);
    });

    it('潰れた箱・壊れた値でも 1×1 以上で、NaN を返さない', () => {
        for (const input of [
            { cssWidth: 0, cssHeight: 0, devicePixelRatio: 2 },
            { cssWidth: -100, cssHeight: 50, devicePixelRatio: 1 },
            { cssWidth: Number.NaN, cssHeight: Number.POSITIVE_INFINITY, devicePixelRatio: Number.NaN },
            { cssWidth: 100, cssHeight: 100, devicePixelRatio: 0 },
        ]) {
            const size = computeSurfaceSize(input);
            expect(Number.isInteger(size.width) && size.width >= 1).toBe(true);
            expect(Number.isInteger(size.height) && size.height >= 1).toBe(true);
            expect(size.cssWidth).toBeGreaterThanOrEqual(0);
        }
        expect(computeSurfaceSize({ cssWidth: 100, cssHeight: 100, devicePixelRatio: 0 })).toMatchObject({
            width: 100,
            height: 100,
        });
    });

    it('どんな入力でも上限を超えない（四捨五入で 1 画素はみ出さない）', () => {
        const limits = { maxPixelRatio: 2, maxPixels: 1000, maxDimension: 64 };
        const values = [0.4, 1, 7.5, 31.6, 31.62, 33, 63.9, 64.4, 100, 999];
        for (const cssWidth of values) {
            for (const cssHeight of values) {
                for (const devicePixelRatio of [0.5, 1, 1.25, 2, 3]) {
                    const size = computeSurfaceSize({ cssWidth, cssHeight, devicePixelRatio }, limits);
                    expect(size.width * size.height).toBeLessThanOrEqual(limits.maxPixels);
                    expect(size.width).toBeLessThanOrEqual(limits.maxDimension);
                    expect(size.height).toBeLessThanOrEqual(limits.maxDimension);
                }
            }
        }
    });
});
