/**
 * 描く面を Component の箱に置く（DOM）。`<canvas>` を作って OffscreenCanvas を Worker に渡し、
 * 大きさ・見えているか・動きを減らすか・画面上の位置を見張って、変わったら Worker に知らせる。
 *
 * 置くのは渡された要素（WorkerModHost の div）の先頭で、大きさは一番近い位置指定のある祖先（Entity の箱）に合わせる。
 * 層（ワールド・overlay・奥）を問わず、箱の DOM があれば動く。面はポインタを受けない（カーソルは Host の入力から読む）。
 */
import type { HostSurfaceContext, HostSurfaceOpened } from '@ubichill/sandbox';
import { type SurfaceRect, UbiError, UbiErrorCode } from '@ubichill/shared';
import { type MotionPreference, motionPreference } from './surfaceActivity';
import { type SurfaceObservation, surfaceStateChanged, surfaceStateOf } from './surfaceModel';

const SURFACE_STYLE = 'position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none;';

const surfaceSequence = { next: 1 };

function canTransfer(): boolean {
    return (
        typeof HTMLCanvasElement !== 'undefined' &&
        typeof HTMLCanvasElement.prototype.transferControlToOffscreen === 'function'
    );
}

function rectOf(canvas: HTMLCanvasElement): SurfaceRect {
    const rect = canvas.getBoundingClientRect();
    return { x: rect.left, y: rect.top, width: rect.width, height: rect.height };
}

function measure(canvas: HTMLCanvasElement): Pick<SurfaceObservation, 'cssWidth' | 'cssHeight' | 'rect'> {
    return { cssWidth: canvas.clientWidth, cssHeight: canvas.clientHeight, rect: rectOf(canvas) };
}

/**
 * 動いている面の画面上の位置を、全部の面で 1 本の requestAnimationFrame で測る。先に全部の位置を読んでから知らせるので、
 * レイアウトの計算は 1 フレームに 1 回で済む（面ごとに rAF を回して読むと、面の数だけ強制レイアウトが起きうる）。
 * 位置はスクロール・視差・Entity の移動のどれでも変わり、そのすべてを知らせてくれる仕組みが無いので毎フレーム見る。
 */
const positions: { readonly tracked: Map<HTMLCanvasElement, (rect: SurfaceRect) => void>; frame: number } = {
    tracked: new Map(),
    frame: 0,
};

function measurePositions(): void {
    positions.frame = 0;
    const measured = [...positions.tracked].map(([canvas, notify]) => [notify, rectOf(canvas)] as const);
    for (const [notify, rect] of measured) notify(rect);
    if (positions.tracked.size > 0 && !positions.frame) positions.frame = requestAnimationFrame(measurePositions);
}

function trackPosition(canvas: HTMLCanvasElement, notify: ((rect: SurfaceRect) => void) | null): void {
    if (notify) positions.tracked.set(canvas, notify);
    else positions.tracked.delete(canvas);
    if (positions.tracked.size === 0 && positions.frame) {
        cancelAnimationFrame(positions.frame);
        positions.frame = 0;
    } else if (positions.tracked.size > 0 && !positions.frame) {
        positions.frame = requestAnimationFrame(measurePositions);
    }
}

/**
 * `container` に面を置いて OffscreenCanvas を返す。片付けは `context.signal`（Worker の終わり・置き直し）で行う。
 * 失敗の code は SDK が頼み直すかを決める: 何度でも同じ失敗は `UNSUPPORTED_FEATURE`、今だけの失敗は `RPC_HANDLER_ERROR`。
 */
export function openModSurface(
    container: HTMLElement | null,
    context: HostSurfaceContext,
    motion: MotionPreference = motionPreference,
): HostSurfaceOpened {
    if (!canTransfer()) {
        throw new UbiError(
            UbiErrorCode.UNSUPPORTED_FEATURE,
            'このブラウザは描く面（OffscreenCanvas）に対応していません',
        );
    }
    // 箱の DOM が付け外しの途中なだけなので、頼み直せば置ける
    if (!container) throw new UbiError(UbiErrorCode.RPC_HANDLER_ERROR, '描く面を置く場所がまだありません');
    if (context.signal.aborted) throw new UbiError(UbiErrorCode.UNSUPPORTED_FEATURE, 'mod は止まっています');

    const surfaceId = `surface-${surfaceSequence.next++}`;
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    canvas.dataset.modSurface = surfaceId;
    canvas.style.cssText = SURFACE_STYLE;
    // mod の UI（ModUIMount）より奥に描く
    container.prepend(canvas);

    const view: { observation: SurfaceObservation } = {
        observation: {
            ...measure(canvas),
            devicePixelRatio: window.devicePixelRatio,
            pageVisible: document.visibilityState === 'visible',
            // IntersectionObserver の最初の知らせが来るまでは、置いた時点で見えているものとして描き始める
            intersecting: true,
            reducedMotion: motion.isReduced(),
        },
    };
    const initial = surfaceStateOf(surfaceId, view.observation);
    const offscreen = (() => {
        try {
            // 移した後は placeholder の大きさを変えられないので、最初の大きさはここで決める
            canvas.width = initial.width;
            canvas.height = initial.height;
            return canvas.transferControlToOffscreen();
        } catch (error) {
            canvas.remove();
            throw new UbiError(UbiErrorCode.UNSUPPORTED_FEATURE, `描く面を渡せませんでした: ${String(error)}`);
        }
    })();
    const sent: { state: typeof initial } = { state: initial };

    // 動いている間だけ位置を見る（カーソルを面の座標に直すのに使う。止まっている間はカーソルに反応しない）
    const followPosition = (): void =>
        trackPosition(canvas, sent.state.activity === 'running' ? (rect) => update({ rect }) : null);

    const update = (patch: Partial<SurfaceObservation>): void => {
        view.observation = { ...view.observation, ...patch };
        const next = surfaceStateOf(surfaceId, view.observation);
        if (surfaceStateChanged(sent.state, next)) {
            sent.state = next;
            context.sendState(next);
            followPosition();
        }
    };

    const resizeObserver = new ResizeObserver(([entry]) => {
        if (!entry) return;
        const box = entry.contentBoxSize[0];
        const device = entry.devicePixelContentBoxSize?.[0];
        update({
            cssWidth: box?.inlineSize ?? canvas.clientWidth,
            cssHeight: box?.blockSize ?? canvas.clientHeight,
            devicePixelWidth: device?.inlineSize,
            devicePixelHeight: device?.blockSize,
            devicePixelRatio: window.devicePixelRatio,
            rect: measure(canvas).rect,
        });
    });
    try {
        // ちょうどの画素数（倍率の変更にも反応する）。対応していないブラウザ（Safari）は CSS の大きさ × 比で数える
        resizeObserver.observe(canvas, { box: 'device-pixel-content-box' });
    } catch {
        resizeObserver.observe(canvas);
    }
    const intersectionObserver = new IntersectionObserver(([entry]) => {
        if (entry) update({ intersecting: entry.isIntersecting });
    });
    intersectionObserver.observe(canvas);

    const onVisibility = (): void => update({ pageVisible: document.visibilityState === 'visible' });
    const onWindowResize = (): void => update({ devicePixelRatio: window.devicePixelRatio });
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('resize', onWindowResize);
    const unsubscribeMotion = motion.subscribe(() => update({ reducedMotion: motion.isReduced() }));

    context.signal.addEventListener(
        'abort',
        () => {
            resizeObserver.disconnect();
            intersectionObserver.disconnect();
            document.removeEventListener('visibilitychange', onVisibility);
            window.removeEventListener('resize', onWindowResize);
            unsubscribeMotion();
            trackPosition(canvas, null);
            canvas.remove();
        },
        { once: true },
    );
    followPosition();

    return { canvas: offscreen, state: initial };
}
