import { describe, expect, it } from 'vitest';
import { bokehCenter, generateBokeh } from './bokeh';

describe('generateBokeh', () => {
    it('同じ種なら同じ光。数は画面に応じて 4〜10', () => {
        expect(generateBokeh(1440, 900, 1)).toEqual(generateBokeh(1440, 900, 1));
        expect(generateBokeh(320, 240, 1).length).toBe(4);
        expect(generateBokeh(8000, 8000, 1).length).toBe(10);
        expect(generateBokeh(0, 900, 1)).toEqual([]);
    });

    it('淡い（星を隠さない）', () => {
        for (const spec of generateBokeh(1440, 900, 4)) expect(spec.brightness).toBeLessThanOrEqual(0.3);
    });

    it('漂っても元の場所から漂う幅を越えない', () => {
        for (const spec of generateBokeh(1440, 900, 2)) {
            for (const t of [0, 13, 999]) {
                const c = bokehCenter(spec, t);
                expect(Math.abs(c.x - spec.x)).toBeLessThanOrEqual(spec.driftX + 1e-9);
                expect(Math.abs(c.y - spec.y)).toBeLessThanOrEqual(spec.driftY + 1e-9);
            }
        }
    });
});
