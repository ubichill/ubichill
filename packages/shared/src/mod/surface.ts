/**
 * 描く面（Ubi.surface）の描画バッファの上限。Host が面の大きさを決めるときと、Worker の封鎖が mod の書き換え
 * （`canvas.width = 16384` など）を抑えるときに同じ値を使う。ページに合成されるバッファが巨大になるとタブが落ちる。
 */
export const SURFACE_LIMITS = {
    /** devicePixelRatio の上限。3 倍の端末でも 2 倍で描く（見た目の差は小さく、GPU の仕事は 2.25 倍違う）。 */
    maxPixelRatio: 2,
    /** 画素数の上限（3840×2160。式で書くと esbuild が副作用ありとみなすので数で書く。#222）。 */
    maxPixels: 8_294_400,
    /** 1 辺の上限（WebGL の MAX_TEXTURE_SIZE が 8192 未満の端末は少ない）。 */
    maxDimension: 8192,
} as const;

export type SurfaceLimits = {
    readonly maxPixelRatio: number;
    readonly maxPixels: number;
    readonly maxDimension: number;
};
