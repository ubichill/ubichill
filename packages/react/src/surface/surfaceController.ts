/**
 * 描く面を Component の箱に置く（DOM）。`<canvas>` を作って OffscreenCanvas を Worker に渡し、
 * 大きさ・見えているか・動きを減らすか・画面上の位置を見張って、変わったら Worker に知らせる。
 *
 * 置くのは渡された要素（WorkerModHost の div）の先頭で、大きさは一番近い位置指定のある祖先（Entity の箱）に合わせる。
 * 層（ワールド・overlay・奥）を問わず、箱の DOM があれば動く。面はポインタを受けない（カーソルは Host の入力から読む）。
 */
import type { HostSurfaceContext, HostSurfaceOpened } from '@ubichill/sandbox';
import { UbiError, UbiErrorCode } from '@ubichill/shared';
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

function measure(canvas: HTMLCanvasElement): Pick<SurfaceObservation, 'cssWidth' | 'cssHeight' | 'rect'> {
    const rect = canvas.getBoundingClientRect();
    return {
        cssWidth: canvas.clientWidth,
        cssHeight: canvas.clientHeight,
        rect: { x: rect.left, y: rect.top, width: rect.width, height: rect.height },
    };
}

/**
 * `container` に面を置いて OffscreenCanvas を返す。片付けは `context.signal`（Worker の終わり）で行う。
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
    if (!container) throw new UbiError(UbiErrorCode.UNSUPPORTED_FEATURE, '描く面を置く場所がありません');
    if (context.signal.aborted) throw new UbiError(UbiErrorCode.UNSUPPORTED_FEATURE, 'mod は止まっています');

    const surfaceId = `surface-${surfaceSequence.next++}`;
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    canvas.dataset.modSurface = surfaceId;
    canvas.style.cssText = SURFACE_STYLE;
    // mod の UI（ModUIMount）より奥に描く
    container.prepend(canvas);

    const view: { observation: SurfaceObservation; frame: number } = {
        observation: {
            ...measure(canvas),
            devicePixelRatio: window.devicePixelRatio,
            pageVisible: document.visibilityState === 'visible',
            // IntersectionObserver の最初の知らせが来るまでは、置いた時点で見えているものとして描き始める
            intersecting: true,
            reducedMotion: motion.isReduced(),
        },
        frame: 0,
    };
    const initial = surfaceStateOf(surfaceId, view.observation);
    // 移した後は placeholder の大きさを変えられないので、最初の大きさはここで決める
    canvas.width = initial.width;
    canvas.height = initial.height;
    const offscreen = canvas.transferControlToOffscreen();
    const sent: { state: typeof initial } = { state: initial };

    const update = (patch: Partial<SurfaceObservation>): void => {
        view.observation = { ...view.observation, ...patch };
        const next = surfaceStateOf(surfaceId, view.observation);
        if (surfaceStateChanged(sent.state, next)) {
            sent.state = next;
            context.sendState(next);
        }
        trackPosition();
    };

    // 動いている間は画面上の位置を毎フレーム確かめる（スクロール・視差・Entity の移動のどれで動いても追える）。
    // カーソルを面の座標に直すのに使う。止まっている間はカーソルに反応しないので見ない。
    const trackPosition = (): void => {
        if (sent.state.activity !== 'running') {
            if (view.frame) cancelAnimationFrame(view.frame);
            view.frame = 0;
            return;
        }
        if (view.frame) return;
        view.frame = requestAnimationFrame(() => {
            view.frame = 0;
            update({ rect: measure(canvas).rect });
        });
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
            if (view.frame) cancelAnimationFrame(view.frame);
            canvas.remove();
        },
        { once: true },
    );
    trackPosition();

    return { canvas: offscreen, state: initial };
}
