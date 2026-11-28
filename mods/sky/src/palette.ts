/**
 * 色の見本。夜と夕暮れの 2 つを持ち、`auto` は見ている人の時刻で混ぜる（16〜19 時が夕暮れ、境目は 1 時間かけて混ぜる）。
 */

export type PaletteName = 'auto' | 'night' | 'dusk';
export const PALETTE_NAMES: readonly PaletteName[] = ['auto', 'night', 'dusk'];

/** 0〜1 の RGB。 */
export type Rgb = readonly [number, number, number];

export interface Palette {
    /** 空の上から地平線まで（4 段）。 */
    readonly sky: readonly [Rgb, Rgb, Rgb, Rgb];
    /** 地平線の向こうからの明かり。 */
    readonly horizonGlow: Rgb;
    readonly milkyWay: Rgb;
    readonly milkyWayCore: Rgb;
    readonly milkyWayStrength: number;
    readonly nebula: readonly [Rgb, Rgb];
    /** 星の見えやすさ（夕暮れは空が明るいので暗い星が見えない）。 */
    readonly starVisibility: number;
    /** 星の色の幅（白に近い・暖かい・冷たい）。 */
    readonly starWhite: Rgb;
    readonly starWarm: Rgb;
    readonly starCool: Rgb;
    readonly glassEdge: Rgb;
    readonly glassFill: Rgb;
    readonly bokeh: readonly [Rgb, Rgb, Rgb];
    readonly line: Rgb;
    readonly meteor: Rgb;
    /** 丘（遠い・近い）の上と下。 */
    readonly hillFar: readonly [Rgb, Rgb];
    readonly hillNear: readonly [Rgb, Rgb];
}

export function hexRgb(hex: string): Rgb {
    const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
    const value = match?.[1] ? Number.parseInt(match[1], 16) : 0;
    return [((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255];
}

export const PALETTES: Readonly<Record<'night' | 'dusk', Palette>> = {
    night: {
        sky: [hexRgb('#050b1f'), hexRgb('#081845'), hexRgb('#0e2c72'), hexRgb('#1f4fa3')],
        horizonGlow: hexRgb('#3f86e0'),
        milkyWay: hexRgb('#9bb8ff'),
        milkyWayCore: hexRgb('#f0e2ff'),
        milkyWayStrength: 0.5,
        nebula: [hexRgb('#2f6fd6'), hexRgb('#6a4fd0')],
        starVisibility: 1,
        starWhite: hexRgb('#f4f8ff'),
        starWarm: hexRgb('#ffe2b8'),
        starCool: hexRgb('#a9c8ff'),
        glassEdge: hexRgb('#eef5ff'),
        glassFill: hexRgb('#9cc4ff'),
        bokeh: [hexRgb('#4f9dff'), hexRgb('#8a74ff'), hexRgb('#ff8f3f')],
        line: hexRgb('#9fd8ff'),
        meteor: hexRgb('#f2f7ff'),
        hillFar: [hexRgb('#0d2152'), hexRgb('#081538')],
        hillNear: [hexRgb('#061030'), hexRgb('#030818')],
    },
    dusk: {
        sky: [hexRgb('#0a0c2a'), hexRgb('#2a2466'), hexRgb('#8a4a86'), hexRgb('#f0915e')],
        horizonGlow: hexRgb('#ffb877'),
        milkyWay: hexRgb('#c9b8ff'),
        milkyWayCore: hexRgb('#ffe1d0'),
        milkyWayStrength: 0.22,
        nebula: [hexRgb('#c2569a'), hexRgb('#5b4fd6')],
        starVisibility: 0.6,
        starWhite: hexRgb('#fff6ee'),
        starWarm: hexRgb('#ffd29a'),
        starCool: hexRgb('#c9c4ff'),
        glassEdge: hexRgb('#fff1e6'),
        glassFill: hexRgb('#ffc9b0'),
        bokeh: [hexRgb('#ff9f6b'), hexRgb('#c27cff'), hexRgb('#ffd27a')],
        line: hexRgb('#ffe6d6'),
        meteor: hexRgb('#fff4ea'),
        hillFar: [hexRgb('#3a2050'), hexRgb('#24143a')],
        hillNear: [hexRgb('#1a0f2c'), hexRgb('#0d0819')],
    },
};

const smoothstep = (edge0: number, edge1: number, x: number): number => {
    const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
    return t * t * (3 - 2 * t);
};

/** 夕暮れの重み（0 は夜、1 は夕暮れ）。`hour` は 0〜24 の小数。境目の前後 30 分ずつで混ぜる。 */
export function duskWeight(hour: number): number {
    if (!Number.isFinite(hour)) return 0;
    const h = ((hour % 24) + 24) % 24;
    return smoothstep(15.5, 16.5, h) * (1 - smoothstep(18.5, 19.5, h));
}

/** 時刻の重みは細かく変えても見た目は変わらないので、空を描き直す回数を減らすために段にする。 */
export const WEIGHT_STEPS = 48;

export function quantizeWeight(weight: number): number {
    return Math.round(Math.min(1, Math.max(0, weight)) * WEIGHT_STEPS) / WEIGHT_STEPS;
}

const mixRgb = (a: Rgb, b: Rgb, t: number): Rgb => [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
];

export function mixPalette(a: Palette, b: Palette, t: number): Palette {
    const m = (x: Rgb, y: Rgb): Rgb => mixRgb(x, y, t);
    return {
        sky: [m(a.sky[0], b.sky[0]), m(a.sky[1], b.sky[1]), m(a.sky[2], b.sky[2]), m(a.sky[3], b.sky[3])],
        horizonGlow: m(a.horizonGlow, b.horizonGlow),
        milkyWay: m(a.milkyWay, b.milkyWay),
        milkyWayCore: m(a.milkyWayCore, b.milkyWayCore),
        milkyWayStrength: a.milkyWayStrength + (b.milkyWayStrength - a.milkyWayStrength) * t,
        nebula: [m(a.nebula[0], b.nebula[0]), m(a.nebula[1], b.nebula[1])],
        starVisibility: a.starVisibility + (b.starVisibility - a.starVisibility) * t,
        starWhite: m(a.starWhite, b.starWhite),
        starWarm: m(a.starWarm, b.starWarm),
        starCool: m(a.starCool, b.starCool),
        glassEdge: m(a.glassEdge, b.glassEdge),
        glassFill: m(a.glassFill, b.glassFill),
        bokeh: [m(a.bokeh[0], b.bokeh[0]), m(a.bokeh[1], b.bokeh[1]), m(a.bokeh[2], b.bokeh[2])],
        line: m(a.line, b.line),
        meteor: m(a.meteor, b.meteor),
        hillFar: [m(a.hillFar[0], b.hillFar[0]), m(a.hillFar[1], b.hillFar[1])],
        hillNear: [m(a.hillNear[0], b.hillNear[0]), m(a.hillNear[1], b.hillNear[1])],
    };
}

/** 選んだ見本と時刻から、夕暮れの重み（0〜1、段にしたもの）を決める。 */
export function paletteWeight(name: PaletteName, hour: number): number {
    if (name === 'night') return 0;
    if (name === 'dusk') return 1;
    return quantizeWeight(duskWeight(hour));
}

export function paletteAt(weight: number): Palette {
    if (weight <= 0) return PALETTES.night;
    if (weight >= 1) return PALETTES.dusk;
    return mixPalette(PALETTES.night, PALETTES.dusk, weight);
}
