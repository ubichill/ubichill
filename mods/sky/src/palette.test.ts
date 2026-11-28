import { describe, expect, it } from 'vitest';
import { duskWeight, hexRgb, mixPalette, PALETTES, paletteAt, paletteWeight, WEIGHT_STEPS } from './palette';

const allColors = (palette: ReturnType<typeof paletteAt>): number[] =>
    Object.values(palette).flatMap((value) => (typeof value === 'number' ? [] : (value as number[][]).flat(2)));

describe('hexRgb', () => {
    it('#rrggbb を 0〜1 にする。読めなければ黒', () => {
        expect(hexRgb('#050b1f')).toEqual([5 / 255, 11 / 255, 31 / 255]);
        expect(hexRgb('ffffff')).toEqual([1, 1, 1]);
        expect(hexRgb('#fff')).toEqual([0, 0, 0]);
        expect(hexRgb('not a color')).toEqual([0, 0, 0]);
    });
});

describe('duskWeight', () => {
    it('昼と夜は 0、17〜18 時は 1、境目のちょうど真ん中は半分', () => {
        expect(duskWeight(12)).toBe(0);
        expect(duskWeight(2)).toBe(0);
        expect(duskWeight(17.5)).toBe(1);
        expect(duskWeight(16)).toBeCloseTo(0.5);
        expect(duskWeight(19)).toBeCloseTo(0.5);
    });

    it('24 時をまたぐ・負の時刻も回して読む。数でなければ夜', () => {
        expect(duskWeight(41.5)).toBe(1);
        expect(duskWeight(-6.5)).toBe(1);
        expect(duskWeight(Number.NaN)).toBe(0);
    });

    it('1 分ごとに見ても跳ばない（ゆっくり混ざる）', () => {
        const minutes = Array.from({ length: 24 * 60 + 1 }, (_, m) => duskWeight(m / 60));
        const jumps = minutes.slice(1).map((w, i) => Math.abs(w - (minutes[i] ?? 0)));
        expect(Math.max(...jumps)).toBeLessThan(0.03);
    });
});

describe('paletteWeight / paletteAt', () => {
    it('夜・夕暮れを選ぶと時刻に関わらず固定', () => {
        expect(paletteWeight('night', 17.5)).toBe(0);
        expect(paletteWeight('dusk', 3)).toBe(1);
    });

    it('auto は段にした重み（描き直しを減らす）', () => {
        const weight = paletteWeight('auto', 16.1);
        expect(weight * WEIGHT_STEPS).toBe(Math.round(weight * WEIGHT_STEPS));
        expect(weight).toBeGreaterThan(0);
        expect(weight).toBeLessThan(1);
    });

    it('端は見本そのもの。空のいちばん上の夜の色は #050b1f', () => {
        expect(paletteAt(0)).toBe(PALETTES.night);
        expect(paletteAt(1.5)).toBe(PALETTES.dusk);
        expect(PALETTES.night.sky[0]).toEqual(hexRgb('#050b1f'));
    });

    it('混ぜた色はどれも 0〜1 に収まり、真ん中は両端の間', () => {
        const mid = mixPalette(PALETTES.night, PALETTES.dusk, 0.5);
        for (const value of allColors(mid)) {
            expect(value).toBeGreaterThanOrEqual(0);
            expect(value).toBeLessThanOrEqual(1);
        }
        const [n, d, m] = [PALETTES.night.sky[3][0], PALETTES.dusk.sky[3][0], mid.sky[3][0]];
        expect(m).toBeCloseTo((n + d) / 2);
    });
});
