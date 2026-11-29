/**
 * ぼやけた光（純粋）。レンズの手前にある光のように、大きくて淡い円がゆっくり漂う。視差は星より大きい。
 */
import { between, createRandom } from './random';

export interface BokehSpec {
    readonly x: number;
    readonly y: number;
    readonly radius: number;
    /** 色見本の bokeh の何番目か。 */
    readonly tone: 0 | 1 | 2;
    readonly brightness: number;
    readonly depth: number;
    readonly driftX: number;
    readonly driftY: number;
    readonly speed: number;
    readonly phase: number;
}

export function generateBokeh(width: number, height: number, seed: number): BokehSpec[] {
    if (!(width > 0 && height > 0)) return [];
    const random = createRandom(seed + 977);
    const count = Math.round(Math.min(10, Math.max(4, (width * height) / 220_000)));
    const scale = Math.min(width, height);
    return Array.from({ length: count }, (_, i) => {
        // 暖かい色の小さな光は地平線の近くに、青い大きな光は空に
        const warm = i % 5 === 4;
        return {
            x: between(random, width * 0.02, width * 0.98),
            y: warm ? between(random, height * 0.62, height * 0.84) : between(random, height * 0.08, height * 0.66),
            radius: scale * (warm ? between(random, 0.02, 0.045) : between(random, 0.04, 0.13)),
            tone: warm ? 2 : random() < 0.6 ? 0 : 1,
            brightness: warm ? between(random, 0.16, 0.26) : between(random, 0.1, 0.22),
            depth: between(random, 0.75, 1.25),
            driftX: between(random, 10, 36),
            driftY: between(random, 6, 22),
            speed: between(random, 0.03, 0.08),
            phase: random() * Math.PI * 2,
        };
    });
}

/** `elapsedSec` の時点の中心（視差のずれを足す前）。 */
export function bokehCenter(spec: BokehSpec, elapsedSec: number): { x: number; y: number } {
    return {
        x: spec.x + spec.driftX * Math.sin(elapsedSec * spec.speed + spec.phase),
        y: spec.y + spec.driftY * Math.sin(elapsedSec * spec.speed * 0.7 + spec.phase * 2.1),
    };
}
