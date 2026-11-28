/**
 * 地平線の丘のシルエット（純粋）。遠い丘と近い丘の 2 枚を、ゆるい波の重ね合わせで作る。
 */
import { between, createRandom } from './random';

export interface HillLayer {
    /** x（CSS px）ごとの丘の上端の y。 */
    readonly xs: readonly number[];
    readonly tops: readonly number[];
    readonly depth: number;
}

/** 丘の層。遠いほど高い位置・低い起伏・小さい視差。 */
export const HILL_LAYERS = [
    { baseline: 0.855, amplitude: 0.045, depth: 0.62 },
    { baseline: 0.915, amplitude: 0.05, depth: 1 },
] as const;

export function generateHills(width: number, height: number, margin: number, seed: number): HillLayer[] {
    if (!(width > 0 && height > 0)) return [];
    const left = -margin;
    const span = width + margin * 2;
    const step = 6;
    const count = Math.ceil(span / step) + 1;
    return HILL_LAYERS.map((layer, index) => {
        const random = createRandom(seed + 101 + index * 31);
        // 縦長の画面で山が尖らないよう、波の長さは幅だけでなく高さにも合わせる
        const reach = Math.max(width, height * 1.6);
        const waves = [0.85, 0.32, 0.12, 0.045].map((fraction, octave) => ({
            frequency: (Math.PI * 2) / (reach * fraction * between(random, 0.85, 1.2)),
            phase: random() * Math.PI * 2,
            weight: [0.5, 0.27, 0.15, 0.08][octave] ?? 0,
        }));
        const xs = Array.from({ length: count }, (_, i) => left + (span * i) / (count - 1));
        const tops = xs.map((x) => {
            const wave = waves.reduce((sum, w) => sum + w.weight * Math.sin(x * w.frequency + w.phase), 0);
            // 波の和は -1〜1 に収まる。上へ盛り上がる向き（y を小さく）にだけ大きく振る
            return height * (layer.baseline - layer.amplitude * (0.5 + 0.5 * wave));
        });
        return { xs, tops, depth: layer.depth };
    });
}
