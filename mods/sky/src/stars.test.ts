import { describe, expect, it } from 'vitest';
import {
    generateStars,
    horizonFade,
    MAX_STARS_PER_LAYER,
    MILKY_WAY,
    milkyWayProfile,
    STAR_LAYERS,
    type Star,
} from './stars';

const options = { width: 1440, height: 900, margin: 40, density: 1, seed: 7 };

describe('generateStars', () => {
    it('同じ種・大きさなら同じ空', () => {
        expect(generateStars(options)).toEqual(generateStars(options));
        expect(generateStars(options)).not.toEqual(generateStars({ ...options, seed: 8 }));
    });

    it('濃さに比例して増え、面が大きいほど増える', () => {
        const base = generateStars(options).length;
        expect(generateStars({ ...options, density: 2 }).length / base).toBeCloseTo(2, 0);
        expect(generateStars({ ...options, width: 2880 }).length).toBeGreaterThan(base * 1.7);
    });

    it('大きさが無い・濃さが 0 以下なら空', () => {
        expect(generateStars({ ...options, width: 0 })).toEqual([]);
        expect(generateStars({ ...options, density: 0 })).toEqual([]);
        expect(generateStars({ ...options, height: Number.NaN })).toEqual([]);
    });

    it('外側の余白の中に収まり、地平線より下にはまかない', () => {
        for (const star of generateStars(options)) {
            expect(star.x).toBeGreaterThanOrEqual(-options.margin);
            expect(star.x).toBeLessThanOrEqual(options.width + options.margin);
            expect(star.y).toBeLessThan(options.height * 0.88 * 1.05);
        }
    });

    it('天の川の帯の中は、外より星が濃い', () => {
        const stars = generateStars({ ...options, density: 2 });
        const inBand = (s: Star) => milkyWayProfile(s.x, s.y, options.width, options.height) > 0.7;
        const outBand = (s: Star) => milkyWayProfile(s.x, s.y, options.width, options.height) < 0.05;
        // 面積で割って比べる（帯の外の方がずっと広い）
        const samples = Array.from({ length: 40_000 }, (_, i) => ({
            x: (i % 200) * (options.width / 200),
            y: Math.floor(i / 200) * ((options.height * 0.6) / 200),
        }));
        const area = (pick: (s: { x: number; y: number }) => boolean) => samples.filter(pick).length;
        const upper = stars.filter((s) => s.y < options.height * 0.6);
        const densityIn = upper.filter(inBand).length / area((p) => inBand(p as Star));
        const densityOut = upper.filter(outBand).length / area((p) => outBand(p as Star));
        expect(densityIn).toBeGreaterThan(densityOut * 1.3);
    });

    it('遠い層ほど奥行きが小さく、光の筋は手前の明るい星だけ', () => {
        const stars = generateStars(options);
        const depthOf = (layer: Star['layer']) => stars.filter((s) => s.layer === layer).map((s) => s.depth);
        expect(Math.max(...depthOf('far'))).toBeLessThan(Math.min(...depthOf('mid')));
        expect(Math.max(...depthOf('mid'))).toBeLessThan(Math.min(...depthOf('near')));
        expect(stars.filter((s) => s.spikes).every((s) => s.layer === 'near')).toBe(true);
        expect(STAR_LAYERS.far.depth).toBeLessThan(STAR_LAYERS.near.depth);
    });

    it('とても大きな面でも 1 層の数に上限を掛ける', () => {
        const stars = generateStars({ ...options, width: 20_000, height: 20_000, density: 2 });
        const far = stars.filter((s) => s.layer === 'far');
        expect(far.length).toBeLessThanOrEqual(MAX_STARS_PER_LAYER);
    });
});

describe('milkyWayProfile / horizonFade', () => {
    it('帯の中央で 1、帯から離れると 0 に近づく', () => {
        expect(milkyWayProfile(1440 * MILKY_WAY.centerX, 900 * MILKY_WAY.centerY, 1440, 900)).toBeCloseTo(1);
        expect(milkyWayProfile(0, 0, 1440, 900)).toBeLessThan(0.01);
        expect(milkyWayProfile(1440, 900, 1440, 900)).toBeLessThan(0.01);
        expect(milkyWayProfile(1, 1, 0, 0)).toBe(0);
    });

    it('空の上は 1、地平線の下は 0、間はなめらか', () => {
        expect(horizonFade(0, 900)).toBe(1);
        expect(horizonFade(900, 900)).toBe(0);
        const middle = horizonFade(900 * 0.88 * 0.8, 900);
        expect(middle).toBeGreaterThan(0);
        expect(middle).toBeLessThan(1);
    });
});
