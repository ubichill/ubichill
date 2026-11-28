/**
 * カーソルで奥行きを出す（純粋）。カーソルの位置を -1〜1 にし、なめらかに追いかけ、奥行き（depth）に比例してずらす。
 * 遠いもの（depth が小さい）ほど小さく動く。カーソルが無いときは、ごくゆっくり揺れる。
 */

export interface Vec2 {
    readonly x: number;
    readonly y: number;
}

export const ORIGIN: Vec2 = { x: 0, y: 0 };

const clamp1 = (value: number): number => Math.min(1, Math.max(-1, value));

/** 面の中のカーソルを -1〜1 に（面の中央が 0）。カーソルが無ければ、時間でゆっくり揺れる位置。 */
export function parallaxTarget(
    pointer: { readonly x: number; readonly y: number } | null,
    size: { readonly width: number; readonly height: number },
    elapsedSec: number,
): Vec2 {
    if (!pointer || !(size.width > 0 && size.height > 0)) {
        return { x: 0.18 * Math.sin(elapsedSec * 0.05), y: 0.1 * Math.sin(elapsedSec * 0.037 + 1.3) };
    }
    return { x: clamp1((pointer.x / size.width) * 2 - 1), y: clamp1((pointer.y / size.height) * 2 - 1) };
}

/** 指数でなめらかに近づける（フレームの間隔が変わっても同じ速さ）。`timeConstantMs` で 63% 近づく。 */
export function approach(current: Vec2, target: Vec2, deltaMs: number, timeConstantMs: number): Vec2 {
    if (!(deltaMs > 0)) return current;
    const k = 1 - Math.exp(-deltaMs / Math.max(1, timeConstantMs));
    return { x: current.x + (target.x - current.x) * k, y: current.y + (target.y - current.y) * k };
}

/** 奥行き 1 のものが端までずれる量（CSS px）。画面が大きいほど大きく、上限・下限を掛ける。 */
export function maxShift(width: number, height: number): number {
    return Math.min(64, Math.max(10, 0.026 * Math.hypot(width, height)));
}

/** カーソルと逆へずらす（覗き込むように見える）。 */
export function layerOffset(parallax: Vec2, depth: number, shift: number): Vec2 {
    return { x: -parallax.x * depth * shift, y: -parallax.y * depth * shift };
}
