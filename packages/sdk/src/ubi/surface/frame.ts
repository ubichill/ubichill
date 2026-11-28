/**
 * 描く面の 1 フレームの計算（純粋）。時間の進め方とポインタの座標の直し方。
 */
import type { SurfaceActivity, SurfaceState } from '@ubichill/shared/mod/types';

/**
 * 1 フレームで進める時間の上限（ms）。重い処理やデバッガで止まった直後に、動きが一気に飛ばないようにする。
 */
export const MAX_FRAME_STEP_MS = 100;

export interface FrameClock {
    /** 動いていた時間の合計（ms）。 */
    readonly elapsedMs: number;
    /** 前に進めたときの時刻。止まった後は null（再開の 1 フレーム目は進めない）。 */
    readonly lastAt: number | null;
}

export const START_CLOCK: FrameClock = { elapsedMs: 0, lastAt: null };

/**
 * 時計を 1 フレーム進める。動いている（running）間だけ時間が進み、止まっていた間・タブが裏だった間は数えない
 * （再開したときに星が飛ばない）。時刻が戻ったり、数でない値が来たりしても進めない。
 */
export function advanceClock(
    clock: FrameClock,
    now: number,
    activity: SurfaceActivity,
): { clock: FrameClock; deltaMs: number } {
    if (activity !== 'running' || !Number.isFinite(now)) {
        return { clock: { elapsedMs: clock.elapsedMs, lastAt: null }, deltaMs: 0 };
    }
    const raw = clock.lastAt === null ? 0 : now - clock.lastAt;
    const deltaMs = Math.min(Math.max(raw, 0), MAX_FRAME_STEP_MS);
    return { clock: { elapsedMs: clock.elapsedMs + deltaMs, lastAt: now }, deltaMs };
}

/** 面の座標でのポインタ（CSS px。面の左上が原点）。画素で使うときは `pixelRatio` を掛ける。 */
export interface SurfacePointer {
    readonly x: number;
    readonly y: number;
    /** 面の中にあるか。外でも座標は返す（端から出たときの動きを作れるように）。 */
    readonly inside: boolean;
}

/**
 * ビューポートの座標を面の座標に直す。画面上の面（rect）が CSS の大きさと違う（拡大・縮小されている）ときは、
 * その比で直す。回転は考えない。面が画面に出ていない（大きさ 0）・座標が数でないときは null。
 */
export function surfacePointer(
    viewport: { readonly x: number; readonly y: number } | null,
    state: Pick<SurfaceState, 'rect' | 'cssWidth' | 'cssHeight'>,
): SurfacePointer | null {
    if (!viewport) return null;
    const { rect, cssWidth, cssHeight } = state;
    if (!(rect.width > 0 && rect.height > 0 && cssWidth > 0 && cssHeight > 0)) return null;
    const x = ((viewport.x - rect.x) * cssWidth) / rect.width;
    const y = ((viewport.y - rect.y) * cssHeight) / rect.height;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    return { x, y, inside: x >= 0 && y >= 0 && x < cssWidth && y < cssHeight };
}

/** 描画バッファの画素 ÷ CSS px。面が潰れている（CSS の大きさ 0）ときは 1。 */
export function pixelRatioOf(state: Pick<SurfaceState, 'width' | 'cssWidth'>): number {
    return state.cssWidth > 0 && state.width > 0 ? state.width / state.cssWidth : 1;
}
