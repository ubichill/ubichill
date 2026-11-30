import { describe, expect, it } from 'vitest';
import { videoShouldPlay, videoSound } from './videoPlayback';

describe('videoShouldPlay', () => {
    it('部屋で、動きを減らしていない人の表のタブでだけ流す', () => {
        expect(videoShouldPlay({ editing: false, reduced: false, hidden: false })).toBe(true);
        expect(videoShouldPlay({ editing: true, reduced: false, hidden: false })).toBe(false);
        expect(videoShouldPlay({ editing: false, reduced: true, hidden: false })).toBe(false);
        expect(videoShouldPlay({ editing: false, reduced: false, hidden: true })).toBe(false);
    });
});

describe('videoSound', () => {
    const full = { volume: 1, muted: false };

    it('音を出す設定で、操作した後だけ、HUD の音量で鳴らす', () => {
        expect(videoSound(true, true, full)).toEqual({ muted: false, volume: 1 });
        expect(videoSound(true, true, { volume: 0.4, muted: false })).toEqual({ muted: false, volume: 0.4 });
    });

    it('音を出さない設定・まだ操作していない・HUD でミュートなら音なし（音量も 0）', () => {
        expect(videoSound(false, true, full)).toEqual({ muted: true, volume: 0 });
        expect(videoSound(true, false, full)).toEqual({ muted: true, volume: 0 });
        expect(videoSound(true, true, { volume: 1, muted: true })).toEqual({ muted: true, volume: 0 });
    });

    it('壊れた音量は 1 として扱い、範囲の外には出さない', () => {
        expect(videoSound(true, true, { volume: Number.NaN, muted: false }).volume).toBe(1);
        expect(videoSound(true, true, { volume: 5, muted: false }).volume).toBe(1);
        expect(videoSound(true, true, { volume: -1, muted: false }).volume).toBe(0);
    });
});
