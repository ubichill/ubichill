import { describe, expect, it } from 'vitest';
import { advanceClock, MAX_FRAME_STEP_MS, pixelRatioOf, START_CLOCK, surfacePointer } from './frame';

describe('advanceClock', () => {
    it('最初のフレームは進めず、次から経過した分だけ進める', () => {
        const first = advanceClock(START_CLOCK, 1000, 'running');
        expect(first).toEqual({ clock: { elapsedMs: 0, lastAt: 1000 }, deltaMs: 0 });
        const second = advanceClock(first.clock, 1016, 'running');
        expect(second).toEqual({ clock: { elapsedMs: 16, lastAt: 1016 }, deltaMs: 16 });
    });

    it('止まっていた間（paused・still）は数えず、再開の 1 フレーム目も進めない', () => {
        const running = advanceClock(advanceClock(START_CLOCK, 0, 'running').clock, 50, 'running').clock;
        const paused = advanceClock(running, 60_000, 'paused');
        expect(paused).toEqual({ clock: { elapsedMs: 50, lastAt: null }, deltaMs: 0 });
        const still = advanceClock(running, 60_000, 'still');
        expect(still.deltaMs).toBe(0);
        const resumed = advanceClock(paused.clock, 120_000, 'running');
        expect(resumed).toEqual({ clock: { elapsedMs: 50, lastAt: 120_000 }, deltaMs: 0 });
    });

    it('重い処理の後でも 1 フレームで進むのは上限まで', () => {
        const clock = { elapsedMs: 0, lastAt: 0 };
        expect(advanceClock(clock, 5_000, 'running').deltaMs).toBe(MAX_FRAME_STEP_MS);
    });

    it('時刻が戻っても・数でなくても時間は戻らない', () => {
        const clock = { elapsedMs: 500, lastAt: 1000 };
        expect(advanceClock(clock, 900, 'running')).toEqual({ clock: { elapsedMs: 500, lastAt: 900 }, deltaMs: 0 });
        expect(advanceClock(clock, Number.NaN, 'running').clock.elapsedMs).toBe(500);
        expect(advanceClock(clock, Number.POSITIVE_INFINITY, 'running').deltaMs).toBe(0);
    });
});

describe('surfacePointer', () => {
    const state = { rect: { x: 100, y: 50, width: 400, height: 300 }, cssWidth: 400, cssHeight: 300 };

    it('ビューポートの座標を面の左上からの CSS px に直す', () => {
        expect(surfacePointer({ x: 300, y: 200 }, state)).toEqual({ x: 200, y: 150, inside: true });
    });

    it('外でも座標は返し、inside で分かる（右端・下端ちょうどは外）', () => {
        expect(surfacePointer({ x: 50, y: 20 }, state)).toEqual({ x: -50, y: -30, inside: false });
        expect(surfacePointer({ x: 500, y: 200 }, state)?.inside).toBe(false);
        expect(surfacePointer({ x: 100, y: 50 }, state)?.inside).toBe(true);
    });

    it('画面上で拡大されている面は、その比で直す', () => {
        const scaled = { rect: { x: 0, y: 0, width: 800, height: 600 }, cssWidth: 400, cssHeight: 300 };
        expect(surfacePointer({ x: 400, y: 300 }, scaled)).toEqual({ x: 200, y: 150, inside: true });
    });

    it('まだ動いていない・面が潰れている・値が壊れているときは null', () => {
        expect(surfacePointer(null, state)).toBeNull();
        expect(surfacePointer({ x: 1, y: 1 }, { ...state, rect: { x: 0, y: 0, width: 0, height: 300 } })).toBeNull();
        expect(surfacePointer({ x: 1, y: 1 }, { ...state, cssHeight: 0 })).toBeNull();
        expect(surfacePointer({ x: Number.NaN, y: 1 }, state)).toBeNull();
        expect(
            surfacePointer({ x: 1, y: 1 }, { ...state, rect: { x: 0, y: 0, width: Number.NaN, height: 1 } }),
        ).toBeNull();
    });
});

describe('pixelRatioOf', () => {
    it('画素 ÷ CSS px。潰れた面は 1', () => {
        expect(pixelRatioOf({ width: 800, cssWidth: 400 })).toBe(2);
        expect(pixelRatioOf({ width: 1, cssWidth: 0 })).toBe(1);
    });
});
