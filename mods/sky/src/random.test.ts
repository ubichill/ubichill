import { describe, expect, it } from 'vitest';
import { createRandom, mixSeed } from './random';

describe('createRandom', () => {
    it('同じ種なら同じ並び、違う種なら違う並び', () => {
        const take = (seed: number) => Array.from({ length: 5 }, createRandom(seed));
        expect(take(1)).toEqual(take(1));
        expect(take(1)).not.toEqual(take(2));
    });

    it('0 以上 1 未満で、偏りが小さい', () => {
        const random = createRandom(42);
        const values = Array.from({ length: 20_000 }, random);
        expect(Math.min(...values)).toBeGreaterThanOrEqual(0);
        expect(Math.max(...values)).toBeLessThan(1);
        expect(values.reduce((a, b) => a + b, 0) / values.length).toBeCloseTo(0.5, 1);
    });
});

describe('mixSeed', () => {
    it('添え字ごとに違う種になり、32 bit に収まる', () => {
        const seeds = new Set(Array.from({ length: 1000 }, (_, i) => mixSeed(7, i)));
        expect(seeds.size).toBe(1000);
        for (const seed of seeds) expect(seed).toBe(seed >>> 0);
    });
});
