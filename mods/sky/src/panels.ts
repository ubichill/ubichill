/**
 * 漂うガラスの板（純粋）。四角形の板が 3D で傾いたまま、ゆっくり回りながら漂う。輪郭は遠近法で画面に写す。
 */
import { between, createRandom, type Random } from './random';

export interface PanelSpec {
    /** 漂う中心（CSS px）。 */
    readonly cx: number;
    readonly cy: number;
    readonly width: number;
    readonly height: number;
    readonly depth: number;
    /** 回る軸（単位ベクトル）と速さ（rad/s）・初めの角度。 */
    readonly axis: readonly [number, number, number];
    readonly spin: number;
    readonly angle: number;
    /** 初めから傾けておく向き（正面を向いた平らな板にしない）。 */
    readonly tiltAxis: readonly [number, number, number];
    readonly tilt: number;
    /** 漂う幅（CSS px）と速さ（rad/s）・位相。 */
    readonly driftX: number;
    readonly driftY: number;
    readonly driftSpeed: number;
    readonly phase: number;
}

export interface PanelPose {
    /** 画面に写した 4 隅（CSS px、時計回り）。 */
    readonly corners: readonly (readonly [number, number])[];
    /** 光の当たり具合（0〜1）。板が光の向きを向くと光る。 */
    readonly glint: number;
    /** 板の大きさ（小さい板は細く暗く描く）。 */
    readonly size: number;
    readonly depth: number;
}

/** 遠近法の焦点距離（CSS px）。小さいほど傾いた板の手前と奥の差が大きい。 */
export const FOCAL_LENGTH = 900;
const LIGHT: readonly [number, number, number] = normalize([-0.35, -0.55, 1]);

function normalize(v: readonly [number, number, number]): [number, number, number] {
    const length = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / length, v[1] / length, v[2] / length];
}

/** ロドリゲスの回転。 */
export function rotate(
    v: readonly [number, number, number],
    axis: readonly [number, number, number],
    angle: number,
): [number, number, number] {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const [kx, ky, kz] = axis;
    const dot = kx * v[0] + ky * v[1] + kz * v[2];
    const cross: [number, number, number] = [ky * v[2] - kz * v[1], kz * v[0] - kx * v[2], kx * v[1] - ky * v[0]];
    return [
        v[0] * c + cross[0] * s + kx * dot * (1 - c),
        v[1] * c + cross[1] * s + ky * dot * (1 - c),
        v[2] * c + cross[2] * s + kz * dot * (1 - c),
    ];
}

const randomAxis = (random: Random): [number, number, number] =>
    normalize([between(random, -1, 1), between(random, -1, 1), between(random, -0.4, 0.4)]);

/** 大きさの種類と、1 メガ画素（CSS px²）あたりの数。大きい板は少なく、小さい板は多く。 */
const PANEL_KINDS = [
    { perMegapixel: 1.6, size: [150, 250], depth: [0.55, 0.75] },
    { perMegapixel: 2.6, size: [60, 120], depth: [0.4, 0.65] },
    { perMegapixel: 5.5, size: [16, 44], depth: [0.25, 0.5] },
] as const;

export function generatePanels(width: number, height: number, seed: number): PanelSpec[] {
    if (!(width > 0 && height > 0)) return [];
    const random = createRandom(seed + 4243);
    const megapixels = (width * height) / 1_000_000;
    const placed: PanelSpec[] = [];
    for (const kind of PANEL_KINDS) {
        const count = Math.max(1, Math.round(kind.perMegapixel * megapixels));
        for (const _index of Array.from({ length: count }, (_, i) => i)) {
            const size =
                between(random, kind.size[0], kind.size[1]) * Math.min(1.4, Math.max(0.6, Math.sqrt(megapixels)));
            const aspect = [1, 1, 0.75, 1.35, 0.5, 2.1][Math.floor(random() * 6)] ?? 1;
            // 重なりすぎないよう、少し試して一番空いている場所に置く（空の上 8 割）
            // 傾いて回っても地平線（高さの 88%）に届かないよう、大きい板ほど上に置く
            const lowest = Math.max(height * 0.1, height * 0.8 - size * 0.75);
            const candidates = Array.from({ length: 8 }, () => ({
                x: between(random, width * 0.04, width * 0.96),
                y: between(random, height * 0.05, Math.min(height * 0.72, lowest)),
            }));
            const spacing = (c: { x: number; y: number }) =>
                placed.reduce(
                    (min, p) => Math.min(min, Math.hypot(p.cx - c.x, p.cy - c.y) - (p.width + size) * 0.45),
                    Number.POSITIVE_INFINITY,
                );
            const spot = candidates.reduce((best, c) => (spacing(c) > spacing(best) ? c : best));
            placed.push({
                cx: spot.x,
                cy: spot.y,
                width: size * Math.sqrt(aspect),
                height: size / Math.sqrt(aspect),
                depth: between(random, kind.depth[0], kind.depth[1]),
                axis: randomAxis(random),
                spin: between(random, 0.025, 0.07) * (random() < 0.5 ? -1 : 1),
                angle: random() * Math.PI * 2,
                tiltAxis: randomAxis(random),
                tilt: between(random, 0.35, 1.05),
                driftX: between(random, 8, 26),
                driftY: between(random, 6, 18),
                driftSpeed: between(random, 0.05, 0.12),
                phase: random() * Math.PI * 2,
            });
        }
    }
    return placed;
}

/** `elapsedSec` の時点の板を画面に写す。`offset` は視差でずらす量。 */
export function panelPose(spec: PanelSpec, elapsedSec: number, offset: { x: number; y: number }): PanelPose {
    const angle = spec.angle + spec.spin * elapsedSec;
    const cx = spec.cx + spec.driftX * Math.sin(elapsedSec * spec.driftSpeed + spec.phase) + offset.x;
    const cy = spec.cy + spec.driftY * Math.sin(elapsedSec * spec.driftSpeed * 0.83 + spec.phase * 1.7) + offset.y;
    const place = (v: readonly [number, number, number]) =>
        rotate(rotate(v, spec.tiltAxis, spec.tilt), spec.axis, angle);
    const hw = spec.width / 2;
    const hh = spec.height / 2;
    const corners = (
        [
            [-hw, -hh, 0],
            [hw, -hh, 0],
            [hw, hh, 0],
            [-hw, hh, 0],
        ] as const
    ).map((corner): [number, number] => {
        const [x, y, z] = place(corner);
        // 板が焦点より手前に来ても割らない（大きく傾いた大きい板でも裏返らない）
        const scale = FOCAL_LENGTH / Math.max(FOCAL_LENGTH * 0.25, FOCAL_LENGTH + z);
        return [cx + x * scale, cy + y * scale];
    });
    const normal = place([0, 0, 1]);
    const facing = Math.abs(normal[0] * LIGHT[0] + normal[1] * LIGHT[1] + normal[2] * LIGHT[2]);
    return { corners, glint: facing ** 10, size: Math.max(spec.width, spec.height), depth: spec.depth };
}
