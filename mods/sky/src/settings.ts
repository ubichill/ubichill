/**
 * Component の data（エディタの設定欄）を読む。改造したクライアントも data を書けるので、形を確かめて範囲に収める。
 */
import { PALETTE_NAMES, type PaletteName } from './palette';

export interface SkySettings {
    readonly palette: PaletteName;
    /** 星の多さ（1 が標準）。 */
    readonly density: number;
    readonly glass: boolean;
    readonly meteors: boolean;
    /** 地平線の丘を描くか。自分で手前の景色を置くワールドは外す。 */
    readonly horizon: boolean;
}

export const DENSITY_RANGE = { min: 0.2, max: 2 } as const;

export const DEFAULT_SETTINGS: SkySettings = {
    palette: 'auto',
    density: 1,
    glass: true,
    meteors: true,
    horizon: true,
};

const flag = (value: unknown, fallback: boolean): boolean => (typeof value === 'boolean' ? value : fallback);

export function readSkySettings(data: unknown): SkySettings {
    const raw = typeof data === 'object' && data !== null ? (data as Record<string, unknown>) : {};
    const palette = PALETTE_NAMES.find((name) => name === raw.palette) ?? DEFAULT_SETTINGS.palette;
    const density =
        typeof raw.density === 'number' && Number.isFinite(raw.density)
            ? Math.min(DENSITY_RANGE.max, Math.max(DENSITY_RANGE.min, raw.density))
            : DEFAULT_SETTINGS.density;
    return {
        palette,
        density,
        glass: flag(raw.glass, DEFAULT_SETTINGS.glass),
        meteors: flag(raw.meteors, DEFAULT_SETTINGS.meteors),
        horizon: flag(raw.horizon, DEFAULT_SETTINGS.horizon),
    };
}

export function sameSettings(a: SkySettings, b: SkySettings): boolean {
    return (
        a.palette === b.palette &&
        a.density === b.density &&
        a.glass === b.glass &&
        a.meteors === b.meteors &&
        a.horizon === b.horizon
    );
}
