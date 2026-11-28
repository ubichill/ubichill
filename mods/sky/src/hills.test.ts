import { describe, expect, it } from 'vitest';
import { generateHills, HILL_LAYERS } from './hills';

describe('generateHills', () => {
    const hills = generateHills(1440, 900, 60, 3);

    it('遠い丘と近い丘の 2 枚。視差は近い方が大きい', () => {
        expect(hills).toHaveLength(2);
        expect(hills[0]?.depth).toBeLessThan(hills[1]?.depth ?? 0);
    });

    it('余白を含む幅を覆い、上端は決めた高さの範囲に収まる', () => {
        hills.forEach((layer, index) => {
            const spec = HILL_LAYERS[index];
            if (!spec) throw new Error('層がない');
            expect(layer.xs[0]).toBe(-60);
            expect(layer.xs.at(-1)).toBeCloseTo(1500);
            for (const top of layer.tops) {
                expect(top).toBeGreaterThanOrEqual(900 * (spec.baseline - spec.amplitude) - 1e-6);
                expect(top).toBeLessThanOrEqual(900 * spec.baseline + 1e-6);
            }
        });
    });

    it('隣の点との段差が小さい（ギザギザにしない）', () => {
        for (const layer of hills) {
            const steps = layer.tops.slice(1).map((top, i) => Math.abs(top - (layer.tops[i] ?? top)));
            expect(Math.max(...steps)).toBeLessThan(3);
        }
    });

    it('縦長の画面でも尖らない（隣の点との傾きが横長と同じくらい）', () => {
        const slope = (layers: ReturnType<typeof generateHills>) =>
            Math.max(
                ...layers.flatMap((layer) =>
                    layer.tops
                        .slice(1)
                        .map(
                            (top, i) =>
                                Math.abs(top - (layer.tops[i] ?? top)) / ((layer.xs[i + 1] ?? 0) - (layer.xs[i] ?? 0)),
                        ),
                ),
            );
        expect(slope(generateHills(390, 844, 20, 3))).toBeLessThan(slope(hills) * 2);
    });

    it('同じ種なら同じ形。大きさが無ければ描かない', () => {
        expect(generateHills(1440, 900, 60, 3)).toEqual(hills);
        expect(generateHills(0, 900, 60, 3)).toEqual([]);
    });
});
