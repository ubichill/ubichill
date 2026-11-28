import { describe, expect, it } from 'vitest';
import { approach, layerOffset, maxShift, ORIGIN, parallaxTarget } from './parallax';

describe('parallaxTarget', () => {
    const size = { width: 800, height: 600 };

    it('中央が 0、端が ±1、面の外は端で止める', () => {
        expect(parallaxTarget({ x: 400, y: 300 }, size, 0)).toEqual({ x: 0, y: 0 });
        expect(parallaxTarget({ x: 0, y: 600 }, size, 0)).toEqual({ x: -1, y: 1 });
        expect(parallaxTarget({ x: -500, y: 5000 }, size, 0)).toEqual({ x: -1, y: 1 });
    });

    it('カーソルが無い・面が潰れているときは、小さくゆっくり揺れるだけ', () => {
        for (const t of [0, 10, 100, 1000]) {
            const target = parallaxTarget(null, size, t);
            expect(Math.abs(target.x)).toBeLessThanOrEqual(0.18);
            expect(Math.abs(target.y)).toBeLessThanOrEqual(0.1);
        }
        expect(Math.abs(parallaxTarget({ x: 1, y: 1 }, { width: 0, height: 0 }, 0).x)).toBeLessThanOrEqual(0.18);
    });
});

describe('approach', () => {
    it('時間が進まなければ動かず、長く経てば目標に着く', () => {
        const target = { x: 1, y: -1 };
        expect(approach(ORIGIN, target, 0, 500)).toBe(ORIGIN);
        expect(approach(ORIGIN, target, Number.NaN, 500)).toBe(ORIGIN);
        const far = approach(ORIGIN, target, 10_000, 500);
        expect(far.x).toBeCloseTo(1, 5);
    });

    it('フレームの間隔が変わっても同じ速さ（16ms 1 回 = 8ms 2 回）', () => {
        const target = { x: 1, y: 1 };
        const once = approach(ORIGIN, target, 16, 500);
        const twice = approach(approach(ORIGIN, target, 8, 500), target, 8, 500);
        expect(twice.x).toBeCloseTo(once.x, 10);
    });
});

describe('layerOffset / maxShift', () => {
    it('カーソルと逆へ、遠いほど小さくずらす', () => {
        const far = layerOffset({ x: 1, y: 0 }, 0.1, 40);
        const near = layerOffset({ x: 1, y: 0 }, 1, 40);
        expect(far.x).toBeLessThan(0);
        expect(Math.abs(far.x)).toBeLessThan(Math.abs(near.x));
    });

    it('ずらす量は画面に比例し、上限と下限がある', () => {
        expect(maxShift(1440, 900)).toBeGreaterThan(maxShift(800, 600));
        expect(maxShift(10_000, 10_000)).toBe(64);
        expect(maxShift(10, 10)).toBe(10);
    });
});
