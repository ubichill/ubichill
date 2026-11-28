/**
 * 星の配置（純粋）。奥行きの違う 3 つの層に分け、天の川の帯の中は多めに、地平線の近くは少なめにまく。
 * 同じ種と大きさなら同じ空になる。
 */
import { between, createRandom, type Random } from './random';

export type StarLayer = 'far' | 'mid' | 'near';

export interface Star {
    readonly x: number;
    readonly y: number;
    /** 見た目の半径（CSS px）。 */
    readonly radius: number;
    readonly brightness: number;
    /** 視差の奥行き（大きいほど手前でよく動く）。 */
    readonly depth: number;
    readonly layer: StarLayer;
    /** またたきの速さ（rad/s）と位相、強さ（0〜1）。 */
    readonly twinkleSpeed: number;
    readonly twinklePhase: number;
    readonly twinkle: number;
    /** 0 は白、正は暖かい、負は冷たい（-1〜1）。 */
    readonly temperature: number;
    /** 光の筋（十字）を出す明るい星。 */
    readonly spikes: boolean;
}

/** 層ごとの奥行き・1 メガ画素（CSS px²）あたりの数・大きさ・明るさ。 */
export const STAR_LAYERS: Readonly<
    Record<StarLayer, { depth: number; perMegapixel: number; radius: [number, number]; brightness: [number, number] }>
> = {
    far: { depth: 0.1, perMegapixel: 1100, radius: [0.5, 0.85], brightness: [0.55, 1.3] },
    mid: { depth: 0.28, perMegapixel: 260, radius: [0.75, 1.2], brightness: [0.75, 1.5] },
    near: { depth: 0.5, perMegapixel: 34, radius: [1.1, 1.8], brightness: [1.2, 2.1] },
};

/** 天の川の帯。シェーダーも同じ値を使う（星の濃いところと帯の明るいところを合わせる）。 */
export const MILKY_WAY = {
    /** 帯の中心（面の幅・高さに対する割合）。 */
    centerX: 0.58,
    centerY: 0.3,
    /** 傾き（度。右上がりが負）。 */
    angleDeg: -28,
    /** 帯の太さ（面の長い辺に対する割合）。 */
    width: 0.11,
} as const;

/** 帯からの近さ（帯の中央で 1、外で 0）。 */
export function milkyWayProfile(x: number, y: number, width: number, height: number): number {
    const scale = Math.max(width, height);
    if (!(scale > 0)) return 0;
    const qx = (x - width * MILKY_WAY.centerX) / scale;
    const qy = (y - height * MILKY_WAY.centerY) / scale;
    const angle = (MILKY_WAY.angleDeg * Math.PI) / 180;
    const across = -Math.sin(angle) * qx + Math.cos(angle) * qy;
    return Math.exp(-((across / MILKY_WAY.width) ** 2));
}

/** 地平線（面の高さの 88%）に近いほど星を減らす（大気で見えにくくなる）。 */
export function horizonFade(y: number, height: number): number {
    if (!(height > 0)) return 1;
    const t = y / (height * 0.88);
    if (t <= 0.62) return 1;
    if (t >= 1.05) return 0;
    return 1 - (t - 0.62) / 0.43;
}

export interface StarFieldOptions {
    readonly width: number;
    readonly height: number;
    /** 視差でずれても端が空かないよう、外側にもまく幅（CSS px）。 */
    readonly margin: number;
    readonly density: number;
    readonly seed: number;
}

/** 天の川の帯の中央で何倍濃くするか（遠い小さな星ほど帯に集まる）。 */
const BAND_BOOST: Readonly<Record<StarLayer, number>> = { far: 2.5, mid: 0.8, near: 0 };

/** 1 つの層の星の数の上限。星が多すぎる（巨大な面・濃さの書き換え）と頂点の処理が重くなる。 */
export const MAX_STARS_PER_LAYER = 6000;

function starOf(random: Random, layer: StarLayer, x: number, y: number): Star {
    const spec = STAR_LAYERS[layer];
    // 暗い星が多く、明るい星は少ない
    const level = random() ** 2.6;
    const kind = random();
    return {
        x,
        y,
        radius: between(random, spec.radius[0], spec.radius[1]) * (0.85 + 0.35 * level),
        brightness: spec.brightness[0] + (spec.brightness[1] - spec.brightness[0]) * level,
        depth: spec.depth * between(random, 0.85, 1.15),
        layer,
        twinkleSpeed: between(random, 0.6, layer === 'far' ? 1.6 : 2.8),
        twinklePhase: random() * Math.PI * 2,
        twinkle: layer === 'far' ? between(random, 0.1, 0.35) : between(random, 0.2, 0.6),
        temperature:
            kind < 0.68
                ? between(random, -0.15, 0.15)
                : kind < 0.88
                  ? between(random, 0.4, 1)
                  : -between(random, 0.5, 1),
        spikes: layer === 'near' && level > 0.55,
    };
}

export function generateStars(options: StarFieldOptions): Star[] {
    const { width, height, margin, density, seed } = options;
    if (!(width > 0 && height > 0) || !(density > 0)) return [];
    const area = (width + margin * 2) * (height + margin * 2);
    return (['far', 'mid', 'near'] as const).flatMap((layer, layerIndex) => {
        const random = createRandom(seed + layerIndex * 7919);
        const target = Math.min(
            MAX_STARS_PER_LAYER,
            Math.round((area / 1_000_000) * STAR_LAYERS[layer].perMegapixel * density),
        );
        // 帯の中は (1 + boost) 倍に濃くする。その分多めに引き、帯の外では target 個になる割合で間引く
        const boost = BAND_BOOST[layer];
        const attempts = Math.ceil(target * (1 + boost));
        return Array.from({ length: attempts }, () => {
            const x = between(random, -margin, width + margin);
            const y = between(random, -margin, height + margin);
            const chance = ((1 + boost * milkyWayProfile(x, y, width, height)) / (1 + boost)) * horizonFade(y, height);
            return random() < chance ? starOf(random, layer, x, y) : null;
        })
            .filter((star): star is Star => star !== null)
            .slice(0, MAX_STARS_PER_LAYER);
    });
}
