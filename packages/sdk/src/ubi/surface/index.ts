/**
 * Ubi.surface — Component の箱に描く面（OffscreenCanvas）。
 *
 * ```ts
 * const surface = await Ubi.surface.open();
 * const gl = surface.canvas.getContext('webgl2');
 * surface.onFrame((frame) => {
 *     gl.viewport(0, 0, frame.width, frame.height);
 *     // frame.elapsedMs・frame.pointer（面の CSS px）で描く
 * });
 * ```
 *
 * 大きさ・止める時は Host が決める。SDK は届いた大きさを canvas に設定してから `onFrame` を呼ぶ。
 * 止まっている（タブが裏・画面の外）間は呼ばず、動きを減らす設定では止まった 1 枚だけ描かせる。
 * 毎フレームの描画は Worker の中で回し、Host には何も送らない。
 *
 * 古い Host（プロトコル v7 以前）には `Ubi.surface` 自体が無い。古い Host でも動かしたい mod は
 * `Ubi.runtime?.supports('surface')` で確かめてから使う。
 */
import { UbiError, UbiErrorCode } from '@ubichill/shared/mod/errors';
import { CommandType } from '@ubichill/shared/mod/protocol';
import type { RpcSurfaceOpenResult, SurfaceActivity, SurfaceState } from '@ubichill/shared/mod/types';
import type { RpcFn } from '../types';
import { advanceClock, type FrameClock, pixelRatioOf, START_CLOCK, type SurfacePointer, surfacePointer } from './frame';

export type { SurfacePointer } from './frame';

/** `onFrame` に渡す 1 フレーム。 */
export interface SurfaceFrame {
    /** 動いていた時間の合計（ms）。止まっている間・タブが裏の間は進まない。 */
    readonly elapsedMs: number;
    /** 前のフレームからの時間（ms）。止まった 1 枚（`still`）では 0。 */
    readonly deltaMs: number;
    /** 描画バッファの画素数（`canvas.width` / `canvas.height` と同じ）。 */
    readonly width: number;
    readonly height: number;
    /** 面の CSS の大きさ（px）。 */
    readonly cssWidth: number;
    readonly cssHeight: number;
    /** 画素 ÷ CSS px。CSS px で描くなら 2D は `ctx.scale(pixelRatio, pixelRatio)`。 */
    readonly pixelRatio: number;
    /** 面の座標でのポインタ（CSS px）。まだ動いていなければ null。 */
    readonly pointer: SurfacePointer | null;
    /** 動きを減らす設定で、止まった 1 枚を描いている。カーソルへの反応・時間で動くものを止める。 */
    readonly still: boolean;
}

export interface Surface {
    /** Worker に移された OffscreenCanvas。`getContext('2d' | 'webgl' | 'webgl2')` で描く。大きさは SDK が合わせる。 */
    readonly canvas: OffscreenCanvas;
    /** Host が決めた今の状態（running / still / paused）。 */
    readonly activity: SurfaceActivity;
    readonly width: number;
    readonly height: number;
    readonly cssWidth: number;
    readonly cssHeight: number;
    readonly pixelRatio: number;
    readonly pointer: SurfacePointer | null;
    /**
     * 描く関数を足す。動いている間は毎フレーム、動きを減らす設定では大きさが変わったときと `requestFrame()` のときだけ、
     * 止まっている間は呼ばない。外すときは返り値を呼ぶ。
     */
    onFrame(draw: (frame: SurfaceFrame) => void): () => void;
    /** 止まった 1 枚を描き直してほしい（設定が変わったなど）。動いている間は次のフレームで描くので何もしない。 */
    requestFrame(): void;
}

export type SurfaceModule = {
    /**
     * この Component の箱に描く面を開く。Host が `<canvas>` を置いて OffscreenCanvas を渡す。1 つの Component に 1 つで、
     * 2 回目からは同じ面を返す。権限 `surface:draw`。
     * OffscreenCanvas を移せないブラウザでは `UNSUPPORTED_FEATURE`、権限が無ければ `CAPABILITY_*` の UbiError で失敗する
     * （何度呼んでも同じ）。それ以外の一時的な失敗（置く場所がまだ無い・タイムアウトなど）のあとは、もう一度呼べば頼み直す。
     * 古い Host には `Ubi.surface` 自体が無いので、`Ubi.runtime?.supports('surface')` で先に確かめる。
     */
    open(): Promise<Surface>;
    /** @internal EVT_SURFACE_STATE */
    _handleState(state: SurfaceState): void;
    /** @internal EVT_INPUT のポインタ（ビューポートの座標） */
    _handlePointer(viewportX: number, viewportY: number): void;
    /** @internal EVT_LIFECYCLE_TICK（Worker に requestAnimationFrame が無いときのフレームの代わり） */
    _handleHostTick(now: number): void;
};

/**
 * 何度頼んでも変わらない失敗（対応していない・権限が無い）。それ以外（Host の例外・1 tick のコマンドの上限・
 * タイムアウト）は、もう一度頼めば開ける。Host は頼み直されると前の面を片付けて置き直す。
 * 最上位に Set を置くと、npm 版の SDK を使う mod のバンドルに残る（#222）ので関数の中で比べる。
 */
function isPermanentFailure(error: unknown): boolean {
    if (!(error instanceof UbiError)) return false;
    return (
        error.code === UbiErrorCode.UNSUPPORTED_FEATURE ||
        error.code === UbiErrorCode.CAPABILITY_DENIED ||
        error.code === UbiErrorCode.CAPABILITY_NOT_DECLARED
    );
}

/**
 * SURFACE_OPEN を待つ時間。Host はすぐ応答するが、mod の最上位のコードが open() を呼んだあと同期的に長く止まると、
 * 応答（初期化の完了を待って届く）より先に既定の 10 秒が切れて、開けた面を受け取り損ねる。
 * 待ち続けない（無限にしない）のは、初期化前のキューがあふれて応答が捨てられたときに、頼み直せるようにするため。
 */
const SURFACE_OPEN_TIMEOUT_MS = 60_000;

/** フレームの合図の出どころ。取り消す関数を返す。 */
type FrameSource = (callback: (now: number) => void) => () => void;

export interface SurfaceModuleDeps {
    rpc: RpcFn;
    /** Host が描く面に対応しているか（プロトコルの版）。 */
    supported(): boolean;
    /** Worker の requestAnimationFrame。無い環境では Host の tick で回す。 */
    requestAnimationFrame?: (callback: (now: number) => void) => number;
    cancelAnimationFrame?: (handle: number) => void;
    log(message: string): void;
}

/** 開いた面 1 つ分の、変わっていく値。 */
interface SurfaceRuntime {
    state: SurfaceState;
    clock: FrameClock;
    /** 止まった 1 枚を描く必要がある。 */
    stillPending: boolean;
    cancelScheduled: (() => void) | null;
    reportedError: boolean;
}

export function createSurfaceModule(deps: SurfaceModuleDeps): SurfaceModule {
    const tickWaiters = new Set<(now: number) => void>();
    const viewport: { current: { x: number; y: number } | null } = { current: null };
    /** open の応答より先に届いた状態（面の id ごと）。 */
    const earlyStates = new Map<string, SurfaceState>();
    const opened = new Map<string, (state: SurfaceState) => void>();
    const opening: { promise: Promise<Surface> | null } = { promise: null };

    const raf = deps.requestAnimationFrame;
    const caf = deps.cancelAnimationFrame;
    const requestFrame: FrameSource =
        raf && caf
            ? (callback) => {
                  const handle = raf(callback);
                  return () => caf(handle);
              }
            : (callback) => {
                  tickWaiters.add(callback);
                  return () => tickWaiters.delete(callback);
              };

    const createSurface = (canvas: OffscreenCanvas, initial: SurfaceState): Surface => {
        const rt: SurfaceRuntime = {
            state: earlyStates.get(initial.surfaceId) ?? initial,
            clock: START_CLOCK,
            stillPending: true,
            cancelScheduled: null,
            reportedError: false,
        };
        earlyStates.delete(initial.surfaceId);
        const drawers = new Set<(frame: SurfaceFrame) => void>();

        // 大きさを変えると中身が消えるので、同じ値は書かない（書くだけで 2D の状態も消える）
        // 縮める辺から書く。伸ばす辺を先に書くと、途中の大きさが画素数の上限を超えて封鎖に切り詰められる
        const applySize = (): void => {
            const { width, height } = rt.state;
            const setWidth = () => {
                if (canvas.width !== width) canvas.width = width;
            };
            const setHeight = () => {
                if (canvas.height !== height) canvas.height = height;
            };
            if (height < canvas.height) {
                setHeight();
                setWidth();
            } else {
                setWidth();
                setHeight();
            }
        };

        const wantsFrame = (): boolean =>
            drawers.size > 0 && (rt.state.activity === 'running' || (rt.state.activity === 'still' && rt.stillPending));

        const schedule = (): void => {
            if (rt.cancelScheduled || !wantsFrame()) return;
            rt.cancelScheduled = requestFrame(step);
        };

        const step = (now: number): void => {
            rt.cancelScheduled = null;
            if (!wantsFrame()) return;
            applySize();
            const activity = rt.state.activity;
            const advanced = advanceClock(rt.clock, now, activity);
            rt.clock = advanced.clock;
            rt.stillPending = false;
            const frame: SurfaceFrame = {
                elapsedMs: advanced.clock.elapsedMs,
                deltaMs: advanced.deltaMs,
                width: rt.state.width,
                height: rt.state.height,
                cssWidth: rt.state.cssWidth,
                cssHeight: rt.state.cssHeight,
                pixelRatio: pixelRatioOf(rt.state),
                pointer: surfacePointer(viewport.current, rt.state),
                still: activity === 'still',
            };
            for (const draw of [...drawers]) {
                try {
                    draw(frame);
                } catch (error) {
                    // 毎フレーム投げる mod でログを溢れさせない
                    if (!rt.reportedError) {
                        rt.reportedError = true;
                        deps.log(`[Ubi.surface] 描く関数が失敗しました: ${String(error)}`);
                    }
                }
            }
            schedule();
        };

        opened.set(initial.surfaceId, (next) => {
            const previous = rt.state;
            rt.state = next;
            const resized = next.width !== previous.width || next.height !== previous.height;
            if (next.activity !== previous.activity || (resized && next.activity === 'still')) rt.stillPending = true;
            if (next.activity === 'paused') {
                rt.cancelScheduled?.();
                rt.cancelScheduled = null;
                rt.clock = { elapsedMs: rt.clock.elapsedMs, lastAt: null };
            }
            // 描く関数が無ければ、描く前に合わせる機会が無いのでここで合わせる
            if (drawers.size === 0) applySize();
            schedule();
        });

        return {
            canvas,
            get activity() {
                return rt.state.activity;
            },
            get width() {
                return rt.state.width;
            },
            get height() {
                return rt.state.height;
            },
            get cssWidth() {
                return rt.state.cssWidth;
            },
            get cssHeight() {
                return rt.state.cssHeight;
            },
            get pixelRatio() {
                return pixelRatioOf(rt.state);
            },
            get pointer() {
                return surfacePointer(viewport.current, rt.state);
            },
            onFrame(draw) {
                drawers.add(draw);
                rt.stillPending = true;
                schedule();
                return () => {
                    drawers.delete(draw);
                };
            },
            requestFrame() {
                rt.stillPending = true;
                schedule();
            },
        };
    };

    return {
        open() {
            opening.promise ??= deps.supported()
                ? deps
                      .rpc<RpcSurfaceOpenResult<OffscreenCanvas> | undefined>(
                          { type: CommandType.SURFACE_OPEN, payload: {} },
                          { timeoutMs: SURFACE_OPEN_TIMEOUT_MS },
                      )
                      .then((result) => {
                          if (!result || typeof result !== 'object' || !result.canvas || !result.state) {
                              throw new UbiError(UbiErrorCode.UNSUPPORTED_FEATURE, '描く面を受け取れませんでした');
                          }
                          return createSurface(result.canvas, result.state);
                      })
                      .catch((error: unknown) => {
                          // 一時的な失敗なら、次の open() でもう一度頼めるようにする
                          if (!isPermanentFailure(error)) opening.promise = null;
                          throw error;
                      })
                : Promise.reject(
                      new UbiError(
                          UbiErrorCode.UNSUPPORTED_FEATURE,
                          'この Host は描く面（Ubi.surface）に対応していません',
                          {
                              feature: 'surface',
                          },
                      ),
                  );
            return opening.promise;
        },
        _handleState(state) {
            const apply = opened.get(state.surfaceId);
            if (apply) apply(state);
            else earlyStates.set(state.surfaceId, state);
        },
        _handlePointer(viewportX, viewportY) {
            viewport.current = { x: viewportX, y: viewportY };
        },
        _handleHostTick(now) {
            const waiters = [...tickWaiters];
            tickWaiters.clear();
            for (const waiter of waiters) waiter(now);
        },
    };
}
