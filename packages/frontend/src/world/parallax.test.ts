import { describe, expect, it } from 'vitest';
import { backdropMediaBox, backgroundMediaPlace, motionPhase, parallaxShift } from './parallax';

describe('parallaxShift', () => {
    it('1・省略・止めるときはずらさない', () => {
        expect(parallaxShift(1, false)).toBeNull();
        expect(parallaxShift(undefined, false)).toBeNull();
        expect(parallaxShift(0.3, true)).toBeNull();
    });

    it('0 はスクロールと同じだけ戻す（画面に固定して見える）', () => {
        expect(parallaxShift(0, false)).toBe(
            'translate(calc(var(--ubi-scroll-x, 0px) * 1), calc(var(--ubi-scroll-y, 0px) * 1))',
        );
    });

    it('手前（1 より大きい）はスクロールの向きにさらに進める', () => {
        expect(parallaxShift(1.5, false)).toContain('* -0.5)');
    });

    it('範囲の外は端に収め、NaN・Infinity は 1 とみなす', () => {
        expect(parallaxShift(99, false)).toContain('* -2)');
        expect(parallaxShift(-4, false)).toContain('* 1)');
        expect(parallaxShift(Number.NaN, false)).toBeNull();
        expect(parallaxShift(Number.POSITIVE_INFINITY, false)).toBeNull();
    });
});

describe('backdropMediaBox', () => {
    const world = { width: 2000, height: 1500 };

    it('省略時はワールドの大きさでワールドといっしょに動く（足す前と同じ見た目）', () => {
        const box = backdropMediaBox(undefined, world, false);
        expect(box.width).toBe('max(100%, calc(100% + (2000px - 100%) * 1))');
        expect(box.transform).toContain('* -1)');
    });

    it('0 は画面の大きさで動かない', () => {
        const box = backdropMediaBox(0, world, false);
        expect(box.width).toBe('100%');
        expect(box.height).toBe('100%');
        expect(box.transform).toBeUndefined();
    });

    it('止めるときは視差を消してワールドといっしょに動かす', () => {
        expect(backdropMediaBox(0, world, true).transform).toContain('* -1)');
    });

    it('背景は 1 より速くしない（画面の外の隙間が見えるため）', () => {
        expect(backdropMediaBox(2, world, false).width).toContain('* 1))');
    });
});

describe('motionPhase', () => {
    it('同じ種なら同じ、周期の中の負の秒', () => {
        const phase = motionPhase('tree-1', 6);
        expect(phase).toBe(motionPhase('tree-1', 6));
        expect(phase).toBeLessThanOrEqual(0);
        expect(phase).toBeGreaterThan(-6);
    });

    it('違う種ならたいてい違う（並べた木がそろって揺れない）', () => {
        const phases = new Set(['a', 'b', 'c', 'd', 'e', 'f'].map((seed) => motionPhase(seed, 6)));
        expect(phases.size).toBeGreaterThan(4);
    });
});

describe('backgroundMediaPlace', () => {
    it('ワールドといっしょに動くとき（1・書いていない・止めるとき）はワールドの中に描く（スクロールに遅れない）', () => {
        expect(backgroundMediaPlace(undefined, false)).toBe('world');
        expect(backgroundMediaPlace(1, false)).toBe('world');
        expect(backgroundMediaPlace(0.2, true)).toBe('world');
        expect(backgroundMediaPlace(Number.NaN, false)).toBe('world');
    });

    it('ワールドより遅く動かすとき（1 未満）だけ奥の層に描く', () => {
        expect(backgroundMediaPlace(0.5, false)).toBe('backdrop');
        expect(backgroundMediaPlace(0, false)).toBe('backdrop');
        // 範囲の外は 0〜1 に収める
        expect(backgroundMediaPlace(-1, false)).toBe('backdrop');
        expect(backgroundMediaPlace(5, false)).toBe('world');
    });
});
