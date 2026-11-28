import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, DENSITY_RANGE, readSkySettings, sameSettings } from './settings';

describe('readSkySettings', () => {
    it('data が無い・形が違うときは既定（色は auto）', () => {
        for (const data of [undefined, null, 'night', 3, []]) {
            expect(readSkySettings(data)).toEqual(DEFAULT_SETTINGS);
        }
        expect(DEFAULT_SETTINGS.palette).toBe('auto');
    });

    it('知らない色の名前は auto に、濃さは範囲に収め、数でなければ既定', () => {
        expect(readSkySettings({ palette: 'sunset' }).palette).toBe('auto');
        expect(readSkySettings({ palette: 'dusk' }).palette).toBe('dusk');
        expect(readSkySettings({ density: 99 }).density).toBe(DENSITY_RANGE.max);
        expect(readSkySettings({ density: -1 }).density).toBe(DENSITY_RANGE.min);
        expect(readSkySettings({ density: Number.NaN }).density).toBe(1);
        expect(readSkySettings({ density: '2' }).density).toBe(1);
    });

    it('真偽は真偽の値だけを読む（文字列の "false" で消さない）', () => {
        expect(readSkySettings({ horizon: false, glass: false, meteors: false })).toMatchObject({
            horizon: false,
            glass: false,
            meteors: false,
        });
        expect(readSkySettings({ horizon: 'false', glass: 0 })).toMatchObject({ horizon: true, glass: true });
    });

    it('同じ設定かどうか', () => {
        expect(sameSettings(DEFAULT_SETTINGS, readSkySettings({}))).toBe(true);
        expect(sameSettings(DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS, horizon: false })).toBe(false);
    });
});
