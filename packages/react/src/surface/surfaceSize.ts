/**
 * 描く面の描画バッファの大きさ（純粋）。Host が決め、mod は変えられない。
 */

export const SURFACE_LIMITS = {
    /** devicePixelRatio の上限。3 倍の端末でも 2 倍で描く（見た目の差は小さく、GPU の仕事は 2.25 倍違う）。 */
    maxPixelRatio: 2,
    /** 画素数の上限（4K 相当）。画面いっぱいの面を高解像度の画面で開いても、ここまで落とす。 */
    maxPixels: 3840 * 2160,
    /** 1 辺の上限（WebGL の MAX_TEXTURE_SIZE が 8192 未満の端末は少ない）。 */
    maxDimension: 8192,
} as const;

export type SurfaceLimits = {
    readonly maxPixelRatio: number;
    readonly maxPixels: number;
    readonly maxDimension: number;
};

export interface SurfaceSizeInput {
    /** 箱の CSS の大きさ（px）。 */
    cssWidth: number;
    cssHeight: number;
    devicePixelRatio: number;
    /** ResizeObserver の device-pixel-content-box（ちょうどの画素数。対応するブラウザだけ）。 */
    devicePixelWidth?: number;
    devicePixelHeight?: number;
}

export interface SurfaceSize {
    width: number;
    height: number;
    cssWidth: number;
    cssHeight: number;
}

const nonNegative = (value: number | undefined): number =>
    value !== undefined && Number.isFinite(value) && value > 0 ? value : 0;

/**
 * 箱の大きさ × devicePixelRatio を、比・画素数・1 辺の上限に収める。縦横の比は保つ（潰れて見えないように）。
 * 箱が潰れていても 1×1 にする（WebGL の描画バッファは 0 にできない）。
 */
export function computeSurfaceSize(input: SurfaceSizeInput, limits: SurfaceLimits = SURFACE_LIMITS): SurfaceSize {
    const cssWidth = nonNegative(input.cssWidth);
    const cssHeight = nonNegative(input.cssHeight);
    const dpr = nonNegative(input.devicePixelRatio) || 1;
    const ratio = Math.min(dpr, limits.maxPixelRatio);
    const devicePixelWidth = nonNegative(input.devicePixelWidth);
    const devicePixelHeight = nonNegative(input.devicePixelHeight);
    // 比を下げていないときは、ブラウザが数えたちょうどの画素を使う（にじまない）。CSS × 比と食い違う値
    // （倍率を変えている途中・エミュレーション）は信じない
    const agrees = (device: number, css: number) => device > 0 && Math.abs(device - css * dpr) <= 2;
    const exact =
        dpr <= limits.maxPixelRatio && agrees(devicePixelWidth, cssWidth) && agrees(devicePixelHeight, cssHeight);
    const rawWidth = exact ? devicePixelWidth : cssWidth * ratio;
    const rawHeight = exact ? devicePixelHeight : cssHeight * ratio;
    const area = rawWidth * rawHeight;
    const scale = Math.min(
        1,
        area > 0 ? Math.sqrt(limits.maxPixels / area) : 1,
        rawWidth > 0 ? limits.maxDimension / rawWidth : 1,
        rawHeight > 0 ? limits.maxDimension / rawHeight : 1,
    );
    const rounded = { width: Math.round(rawWidth * scale), height: Math.round(rawHeight * scale) };
    // 四捨五入で上限を 1 画素でも超えるなら切り捨てる
    const fits =
        rounded.width * rounded.height <= limits.maxPixels &&
        rounded.width <= limits.maxDimension &&
        rounded.height <= limits.maxDimension;
    return {
        width: Math.max(1, fits ? rounded.width : Math.floor(rawWidth * scale)),
        height: Math.max(1, fits ? rounded.height : Math.floor(rawHeight * scale)),
        cssWidth,
        cssHeight,
    };
}
