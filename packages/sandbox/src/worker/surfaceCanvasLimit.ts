/**
 * 描く面の canvas の大きさの上限（純粋な計算と、どの canvas が描く面か）。封鎖（lockdown.ts）がこれを使って
 * OffscreenCanvas の width / height の setter と WebGL の drawingBufferStorage を抑える。
 *
 * 上限は事故を防ぐためのもの（大きさの計算違いで、ページに合成される描画バッファが巨大になりタブが落ちる）。
 * わざとタブを落とす mod は防げない（巨大な ArrayBuffer・テクスチャ・自分で作った OffscreenCanvas でも同じことができる）。
 * そのため上限をかけるのは Host から移された描く面の canvas だけにし、mod が自分で作った OffscreenCanvas には触らない。
 */

/** OffscreenCanvas の大きさの上限（描く面の上限 `SURFACE_LIMITS` と同じ値を渡す）。 */
export interface CanvasLimits {
    readonly maxDimension: number;
    readonly maxPixels: number;
}

export interface CanvasSize {
    readonly width: number;
    readonly height: number;
}

/** Host が SURFACE_OPEN の応答で移した描く面の canvas。 */
const surfaceCanvases = new WeakSet<object>();

/** Host から移された描く面の canvas として覚える（大きさの上限をかける対象にする）。 */
export function markSurfaceCanvas(canvas: object): void {
    surfaceCanvases.add(canvas);
}

export function isSurfaceCanvas(value: unknown): boolean {
    return typeof value === 'object' && value !== null && surfaceCanvases.has(value);
}

/**
 * 1 辺だけを書き換えるとき（`canvas.width` / `canvas.height`）の値。縮めるのはいつでもでき、伸ばすときだけ
 * 1 辺の上限と「もう一方の辺 × この辺 ≦ 画素数の上限」に収まるよう切り詰める。
 * 1 辺ずつ決まるので結果は書く順に左右される。両辺を変えるなら縮める辺から書く（SDK はそうしている）。
 */
export function clampCanvasSide(requested: number, otherSide: number, limits: CanvasLimits): number {
    const max = Math.max(1, Math.min(limits.maxDimension, Math.floor(limits.maxPixels / Math.max(1, otherSide))));
    return Math.min(requested, max);
}

/** 両辺を一度に決めるとき（drawingBufferStorage）の大きさ。1 辺の上限に抑え、画素数が超えれば縦横比を保って縮める。 */
export function clampCanvasSize(size: CanvasSize, limits: CanvasLimits): CanvasSize {
    const width = Math.min(size.width, limits.maxDimension);
    const height = Math.min(size.height, limits.maxDimension);
    const pixels = width * height;
    if (pixels <= limits.maxPixels) return { width, height };
    const scale = Math.sqrt(limits.maxPixels / pixels);
    return { width: Math.max(1, Math.floor(width * scale)), height: Math.max(1, Math.floor(height * scale)) };
}

/**
 * WebGL の GLsizei（WebIDL の long）と同じ変換。先に変換してから上限と比べる（`2 ** 32 + 100000` や
 * `-(2 ** 32) + 100000` は元の関数の中で 100000 になるので、変換前の値で比べると上限をすり抜ける）。
 */
export const toGlSizei = (value: unknown): number => Number(value) | 0;
