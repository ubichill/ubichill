import { BACKGROUND_VIDEO_FADE_MAX } from '@ubichill/shared';

/** 最後のコマを写す絵の長い辺。背景はぼかすように消えていくので、4K を等倍で写さない */
export const LOOP_FADE_MAX_EDGE = 1920;

/**
 * 最後のコマを写す canvas の大きさ。動画の縦横比のまま、長い辺を maxEdge 以下にする（小さい動画は大きくしない）。
 * まだ大きさが分からない（読み込み前）ときは null。
 */
export function loopFadeCanvasSize(
    video: { width: number; height: number },
    maxEdge: number = LOOP_FADE_MAX_EDGE,
): { width: number; height: number } | null {
    const { width, height } = video;
    if (!(width > 0 && height > 0)) return null;
    const scale = Math.min(1, maxEdge / Math.max(width, height));
    return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** つなぎ目を消す秒数。書いていない・壊れた値は 0（そのまま戻る）、上限より長くしない */
export function loopFadeSeconds(value: number | undefined): number {
    if (value === undefined || !Number.isFinite(value) || value <= 0) return 0;
    return Math.min(value, BACKGROUND_VIDEO_FADE_MAX);
}
