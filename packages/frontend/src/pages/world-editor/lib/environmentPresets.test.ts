import { describe, expect, it } from 'vitest';
import {
    BACKGROUND_PARALLAX_PRESETS,
    BACKGROUND_VIDEO_FADE_PRESETS,
    nearestPreset,
    presetToStored,
} from './environmentPresets';

describe('nearestPreset', () => {
    it('書いていなければ既定（視差 1・つなぎ目 0）を選ぶ', () => {
        expect(nearestPreset(BACKGROUND_PARALLAX_PRESETS, undefined, 1)).toBe(1);
        expect(nearestPreset(BACKGROUND_VIDEO_FADE_PRESETS, undefined, 0)).toBe(0);
    });

    it('手で書いた中途半端な値は一番近い見本に見せる', () => {
        expect(nearestPreset(BACKGROUND_PARALLAX_PRESETS, 0.3, 1)).toBe(0.2);
        expect(nearestPreset(BACKGROUND_PARALLAX_PRESETS, 0.8, 1)).toBe(1);
        expect(nearestPreset(BACKGROUND_VIDEO_FADE_PRESETS, 3, 0)).toBe(2);
        expect(nearestPreset(BACKGROUND_VIDEO_FADE_PRESETS, 0.1, 0)).toBe(0);
    });

    it('ちょうど真ん中なら先に並んでいる見本', () => {
        expect(nearestPreset(BACKGROUND_VIDEO_FADE_PRESETS, 0.75, 0)).toBe(0.5);
    });

    it('見本が空なら値をそのまま返す', () => {
        expect(nearestPreset([], 0.4, 1)).toBe(0.4);
        expect(nearestPreset([], undefined, 1)).toBe(1);
    });
});

describe('presetToStored', () => {
    it('既定と同じ値は書かない', () => {
        expect(presetToStored(1, 1)).toBeUndefined();
        expect(presetToStored(0, 0)).toBeUndefined();
    });

    it('既定と違う値はそのまま書く（0 も消さない）', () => {
        expect(presetToStored(0, 1)).toBe(0);
        expect(presetToStored(0.5, 0)).toBe(0.5);
    });
});
