/**
 * Host が観測した面の様子から、Worker に送る状態を作る（純粋）。送るのは変わったときだけ。
 */
import { SURFACE_LIMITS, type SurfaceLimits, type SurfaceRect, type SurfaceState } from '@ubichill/shared';
import { decideSurfaceActivity } from './surfaceActivity';
import { computeSurfaceSize } from './surfaceSize';

/** DOM から観測したもの。 */
export interface SurfaceObservation {
    cssWidth: number;
    cssHeight: number;
    devicePixelRatio: number;
    devicePixelWidth?: number;
    devicePixelHeight?: number;
    /** 画面上の面（getBoundingClientRect）。 */
    rect: SurfaceRect;
    pageVisible: boolean;
    /** IntersectionObserver が画面に入っていると言った。 */
    intersecting: boolean;
    reducedMotion: boolean;
}

export function surfaceStateOf(
    surfaceId: string,
    observation: SurfaceObservation,
    limits: SurfaceLimits = SURFACE_LIMITS,
): SurfaceState {
    const size = computeSurfaceSize(observation, limits);
    const { x, y, width, height } = observation.rect;
    const finite = (value: number): number => (Number.isFinite(value) ? value : 0);
    return {
        surfaceId,
        width: size.width,
        height: size.height,
        cssWidth: size.cssWidth,
        cssHeight: size.cssHeight,
        rect: { x: finite(x), y: finite(y), width: finite(width), height: finite(height) },
        activity: decideSurfaceActivity({
            pageVisible: observation.pageVisible,
            // 大きさの無い面は IntersectionObserver が「入っている」と言っても見えない
            onScreen: observation.intersecting && size.cssWidth > 0 && size.cssHeight > 0,
            reducedMotion: observation.reducedMotion,
        }),
    };
}

/** 画面上の位置の、送るまでもない揺れ（CSS px）。スクロールの小数の揺れで毎フレーム送らない。 */
export const RECT_EPSILON = 0.5;

const near = (a: number, b: number): boolean => Math.abs(a - b) < RECT_EPSILON;

/** 前に送った状態から、送り直すほど変わったか。 */
export function surfaceStateChanged(previous: SurfaceState | null, next: SurfaceState): boolean {
    if (!previous) return true;
    return (
        previous.surfaceId !== next.surfaceId ||
        previous.width !== next.width ||
        previous.height !== next.height ||
        previous.cssWidth !== next.cssWidth ||
        previous.cssHeight !== next.cssHeight ||
        previous.activity !== next.activity ||
        !near(previous.rect.x, next.rect.x) ||
        !near(previous.rect.y, next.rect.y) ||
        !near(previous.rect.width, next.rect.width) ||
        !near(previous.rect.height, next.rect.height)
    );
}
