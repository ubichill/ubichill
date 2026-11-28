import { describe, expect, it } from 'vitest';
import { METEOR_SLOT_SEC, meteorsAt } from './meteors';

const W = 1440;
const H = 900;

describe('meteorsAt', () => {
    it('同じ時刻なら同じ流れ星（止めて再開しても同じ空）', () => {
        for (const t of [0.5, 13.37, 1234.5]) expect(meteorsAt(t, W, H, 1)).toEqual(meteorsAt(t, W, H, 1));
    });

    it('10 分でおよそ 1 分に数回流れる（多すぎず、少なすぎず）', () => {
        const starts = new Set<number>();
        for (const i of Array.from({ length: 600 * 20 }, (_, n) => n)) {
            const t = i / 20;
            if (meteorsAt(t, W, H, 1).length > 0) starts.add(Math.floor(t / METEOR_SLOT_SEC));
        }
        expect(starts.size).toBeGreaterThan(35);
        expect(starts.size).toBeLessThan(110);
    });

    it('明るさは 0〜1、尾は進む向きの後ろにある', () => {
        const samples = Array.from({ length: 60 * 60 }, (_, i) => i / 60);
        const moving = samples.flatMap((t) => {
            const now = meteorsAt(t, W, H, 2);
            const next = meteorsAt(t + 1 / 60, W, H, 2);
            return now.length === 1 && next.length === 1 && now[0] && next[0] ? [[now[0], next[0]] as const] : [];
        });
        expect(moving.length).toBeGreaterThan(0);
        for (const [now, next] of moving) {
            expect(now.alpha).toBeGreaterThanOrEqual(0);
            expect(now.alpha).toBeLessThanOrEqual(1);
            const motion = [next.head[0] - now.head[0], next.head[1] - now.head[1]];
            const back = [now.tail[0] - now.head[0], now.tail[1] - now.head[1]];
            expect(motion[0] * back[0] + motion[1] * back[1]).toBeLessThanOrEqual(1e-9);
            // 下へ向かって流れる
            expect(motion[1]).toBeGreaterThanOrEqual(0);
        }
    });

    it('流れ始めは暗い（いきなり光らない）', () => {
        const samples = Array.from({ length: 6000 }, (_, i) => i / 100);
        const firsts = samples.filter((t) => meteorsAt(t, W, H, 3).length > meteorsAt(t - 0.01, W, H, 3).length);
        expect(firsts.length).toBeGreaterThan(0);
        for (const t of firsts) {
            for (const meteor of meteorsAt(t, W, H, 3)) expect(meteor.alpha).toBeLessThan(0.35);
        }
    });

    it('負の時刻・数でない時刻・大きさの無い面では流れない', () => {
        expect(meteorsAt(-1, W, H, 1)).toEqual([]);
        expect(meteorsAt(Number.NaN, W, H, 1)).toEqual([]);
        expect(meteorsAt(10, 0, H, 1)).toEqual([]);
    });
});
