import { describe, expect, it } from 'vitest';
import { LOOP_FADE_MAX_EDGE, loopFadeCanvasSize, loopFadeSeconds } from './backgroundVideoLoop';

describe('loopFadeCanvasSize', () => {
    it('4K は縦横比のまま長い辺を上限まで縮める', () => {
        expect(loopFadeCanvasSize({ width: 3840, height: 2160 })).toEqual({ width: LOOP_FADE_MAX_EDGE, height: 1080 });
        expect(loopFadeCanvasSize({ width: 2160, height: 3840 })).toEqual({ width: 1080, height: LOOP_FADE_MAX_EDGE });
    });

    it('上限より小さい動画は大きくしない', () => {
        expect(loopFadeCanvasSize({ width: 640, height: 360 })).toEqual({ width: 640, height: 360 });
        expect(loopFadeCanvasSize({ width: LOOP_FADE_MAX_EDGE, height: 10 })).toEqual({
            width: LOOP_FADE_MAX_EDGE,
            height: 10,
        });
    });

    it('極端に細長くても 0 画素にしない', () => {
        expect(loopFadeCanvasSize({ width: 100_000, height: 10 })).toEqual({ width: LOOP_FADE_MAX_EDGE, height: 1 });
    });

    it('読み込み前（0）や壊れた値は null', () => {
        expect(loopFadeCanvasSize({ width: 0, height: 0 })).toBeNull();
        expect(loopFadeCanvasSize({ width: 1920, height: 0 })).toBeNull();
        expect(loopFadeCanvasSize({ width: Number.NaN, height: 1080 })).toBeNull();
        expect(loopFadeCanvasSize({ width: -1, height: 1080 })).toBeNull();
    });
});

describe('loopFadeSeconds', () => {
    it('書いていない・0 以下・数でない値はそのまま戻る（0）', () => {
        expect(loopFadeSeconds(undefined)).toBe(0);
        expect(loopFadeSeconds(0)).toBe(0);
        expect(loopFadeSeconds(-1)).toBe(0);
        expect(loopFadeSeconds(Number.NaN)).toBe(0);
        expect(loopFadeSeconds(Number.POSITIVE_INFINITY)).toBe(0);
    });

    it('上限より長くしない', () => {
        expect(loopFadeSeconds(1)).toBe(1);
        expect(loopFadeSeconds(99)).toBe(3);
    });
});
