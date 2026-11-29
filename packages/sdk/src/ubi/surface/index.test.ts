import { UbiError, UbiErrorCode } from '@ubichill/shared/mod/errors';
import type { SurfaceState } from '@ubichill/shared/mod/types';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UbiSDK } from '../index';
import type { RpcFn } from '../types';
import { createSurfaceModule, type SurfaceFrame } from '.';

/** 大きさを書いた回数を数える偽の OffscreenCanvas（書くと中身が消えるので、無駄に書いていないかを見る）。 */
function fakeCanvas(width: number, height: number) {
    const size = { width, height, writes: 0 };
    const canvas = {
        get width() {
            return size.width;
        },
        set width(value: number) {
            size.writes += 1;
            size.width = value;
        },
        get height() {
            return size.height;
        },
        set height(value: number) {
            size.writes += 1;
            size.height = value;
        },
    };
    return { canvas: canvas as unknown as OffscreenCanvas, size };
}

const baseState: SurfaceState = {
    surfaceId: 's1',
    width: 800,
    height: 600,
    cssWidth: 400,
    cssHeight: 300,
    rect: { x: 0, y: 0, width: 400, height: 300 },
    activity: 'running',
};

/** 手で進める requestAnimationFrame。 */
function fakeFrames() {
    const queue = new Map<number, (now: number) => void>();
    const counter = { next: 1 };
    return {
        requestAnimationFrame: (callback: (now: number) => void) => {
            const handle = counter.next++;
            queue.set(handle, callback);
            return handle;
        },
        cancelAnimationFrame: (handle: number) => {
            queue.delete(handle);
        },
        pending: () => queue.size,
        run(now: number) {
            const callbacks = [...queue.values()];
            queue.clear();
            for (const callback of callbacks) callback(now);
        },
    };
}

function setup(options: { supported?: boolean; state?: SurfaceState; frames?: boolean } = {}) {
    const { canvas, size } = fakeCanvas(options.state?.width ?? baseState.width, options.state?.height ?? 600);
    const rpc = vi.fn(async () => ({ canvas, state: options.state ?? baseState }));
    const frames = fakeFrames();
    const log = vi.fn();
    const surfaces = createSurfaceModule({
        rpc: rpc as unknown as RpcFn,
        supported: () => options.supported ?? true,
        ...(options.frames === false
            ? {}
            : {
                  requestAnimationFrame: frames.requestAnimationFrame,
                  cancelAnimationFrame: frames.cancelAnimationFrame,
              }),
        log,
    });
    return { surfaces, rpc, frames, size, log, canvas };
}

const collect = () => {
    const frames: SurfaceFrame[] = [];
    return { frames, draw: (frame: SurfaceFrame) => frames.push(frame) };
};

describe('Ubi.surface.open', () => {
    it('古い Host には頼まずに UNSUPPORTED_FEATURE で失敗する', async () => {
        const { surfaces, rpc } = setup({ supported: false });
        await expect(surfaces.open()).rejects.toMatchObject({ code: UbiErrorCode.UNSUPPORTED_FEATURE });
        expect(rpc).not.toHaveBeenCalled();
    });

    it('何度呼んでも頼むのは 1 回で、同じ面を返す', async () => {
        const { surfaces, rpc, canvas } = setup();
        const [a, b] = await Promise.all([surfaces.open(), surfaces.open()]);
        expect(a).toBe(b);
        expect(a.canvas).toBe(canvas);
        expect(rpc).toHaveBeenCalledTimes(1);
        expect(rpc).toHaveBeenCalledWith({ type: 'SURFACE_OPEN', payload: {} }, { timeoutMs: 60_000 });
    });

    it('Host が面を返さなければ（古い・壊れた Host）失敗にする', async () => {
        const surfaces = createSurfaceModule({
            rpc: (async () => undefined) as unknown as RpcFn,
            supported: () => true,
            log: vi.fn(),
        });
        const error = await surfaces.open().catch((e: unknown) => e);
        expect(error).toBeInstanceOf(UbiError);
        expect((error as UbiError).code).toBe(UbiErrorCode.UNSUPPORTED_FEATURE);
    });

    it('一時的な失敗（タイムアウト・Host の例外・置く場所がまだ無い・コマンドの上限）のあとは、もう一度呼べば頼み直す', async () => {
        const { canvas } = fakeCanvas(800, 600);
        const rpc = vi
            .fn()
            .mockRejectedValueOnce(new UbiError(UbiErrorCode.RPC_TIMEOUT, 'timeout'))
            .mockRejectedValueOnce(new Error('handler threw'))
            .mockRejectedValueOnce(new UbiError(UbiErrorCode.RPC_HANDLER_ERROR, '置く場所がまだありません'))
            .mockRejectedValueOnce(new UbiError(UbiErrorCode.RESOURCE_LIMIT_EXCEEDED, '1 tick の上限'))
            .mockResolvedValue({ canvas, state: baseState });
        const surfaces = createSurfaceModule({ rpc: rpc as unknown as RpcFn, supported: () => true, log: vi.fn() });
        await expect(surfaces.open()).rejects.toMatchObject({ code: UbiErrorCode.RPC_TIMEOUT });
        await expect(surfaces.open()).rejects.toThrow('handler threw');
        await expect(surfaces.open()).rejects.toMatchObject({ code: UbiErrorCode.RPC_HANDLER_ERROR });
        await expect(surfaces.open()).rejects.toMatchObject({ code: UbiErrorCode.RESOURCE_LIMIT_EXCEEDED });
        const surface = await surfaces.open();
        expect(surface.canvas).toBe(canvas);
        expect(await surfaces.open()).toBe(surface);
        expect(rpc).toHaveBeenCalledTimes(5);
    });

    it.each([UbiErrorCode.UNSUPPORTED_FEATURE, UbiErrorCode.CAPABILITY_DENIED, UbiErrorCode.CAPABILITY_NOT_DECLARED])(
        '%s は何度呼んでも変わらないので、頼み直さない',
        async (code) => {
            const rpc = vi.fn().mockRejectedValue(new UbiError(code, 'no'));
            const surfaces = createSurfaceModule({ rpc: rpc as unknown as RpcFn, supported: () => true, log: vi.fn() });
            await expect(surfaces.open()).rejects.toMatchObject({ code });
            await expect(surfaces.open()).rejects.toMatchObject({ code });
            expect(rpc).toHaveBeenCalledTimes(1);
        },
    );

    it('応答より先に届いた状態を使う', async () => {
        const { surfaces } = setup();
        surfaces._handleState({ ...baseState, activity: 'paused', width: 100 });
        const surface = await surfaces.open();
        expect(surface.activity).toBe('paused');
        expect(surface.width).toBe(100);
    });
});

describe('Ubi.surface.open の待ち時間（UbiSDK）', () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    /** 本物の UbiSDK。Host への送信を記録し、応答を流し込める。 */
    function harness() {
        const sent: { type: string; id?: string }[] = [];
        const sdk = new UbiSDK((cmd) => {
            sent.push(cmd as { type: string; id?: string });
        });
        sdk._setHostProtocolVersion(8);
        const respond = (id: string, data: unknown) =>
            sdk._dispatchEvent({ type: 'EVT_RPC_RESPONSE', id, success: true, data });
        const openId = () => sent.find((cmd) => cmd.type === 'SURFACE_OPEN')?.id ?? '';
        return { sdk, sent, respond, openId };
    }

    it('既定の 10 秒を過ぎても待ち、遅れて届いた面を受け取る（最上位で open() のあと長く止まる mod）', async () => {
        vi.useFakeTimers();
        const { sdk, sent, respond, openId } = harness();
        const opening = sdk.surface.open();
        await vi.advanceTimersByTimeAsync(30_000);
        expect(sent.some((cmd) => cmd.type === 'CMD_ABORT')).toBe(false);

        const { canvas } = fakeCanvas(800, 600);
        respond(openId(), { canvas, state: baseState });
        expect((await opening).canvas).toBe(canvas);
    });

    it('それでも応答が届かなければ RPC_TIMEOUT で失敗し、もう一度呼べば頼み直す', async () => {
        vi.useFakeTimers();
        const { sdk, sent, respond } = harness();
        const opening = sdk.surface.open().catch((error: unknown) => error);
        await vi.advanceTimersByTimeAsync(60_000);
        expect(await opening).toMatchObject({ code: UbiErrorCode.RPC_TIMEOUT });

        const retry = sdk.surface.open();
        const ids = sent.filter((cmd) => cmd.type === 'SURFACE_OPEN').map((cmd) => cmd.id);
        expect(ids).toHaveLength(2);
        const { canvas } = fakeCanvas(800, 600);
        respond(ids[1] ?? '', { canvas, state: baseState });
        expect((await retry).canvas).toBe(canvas);
    });
});

describe('Ubi.surface のフレーム', () => {
    it('動いている間は毎フレーム呼び、時間を進める', async () => {
        const { surfaces, frames } = setup();
        const surface = await surfaces.open();
        const { frames: drawn, draw } = collect();
        surface.onFrame(draw);
        frames.run(1000);
        frames.run(1016);
        frames.run(1032);
        expect(drawn.map((f) => [f.elapsedMs, f.deltaMs])).toEqual([
            [0, 0],
            [16, 16],
            [32, 16],
        ]);
        expect(drawn[0]).toMatchObject({ width: 800, height: 600, pixelRatio: 2, still: false, pointer: null });
    });

    it('大きさは描く直前に合わせ、変わっていなければ canvas に書かない（書くと中身が消える）', async () => {
        const { surfaces, frames, size } = setup();
        const surface = await surfaces.open();
        surface.onFrame(() => {});
        frames.run(0);
        frames.run(16);
        expect(size.writes).toBe(0);

        surfaces._handleState({ ...baseState, width: 1000 });
        expect(size.writes).toBe(0);
        frames.run(32);
        expect(size).toEqual({ width: 1000, height: 600, writes: 1 });
    });

    it('止まったら呼ばず、予約したフレームも取り消し、再開しても止まっていた時間で飛ばない', async () => {
        const { surfaces, frames } = setup();
        const surface = await surfaces.open();
        const { frames: drawn, draw } = collect();
        surface.onFrame(draw);
        frames.run(0);
        frames.run(16);
        surfaces._handleState({ ...baseState, activity: 'paused' });
        expect(frames.pending()).toBe(0);
        frames.run(5_000);
        expect(drawn).toHaveLength(2);

        surfaces._handleState({ ...baseState, activity: 'running' });
        frames.run(60_000);
        frames.run(60_016);
        expect(drawn.map((f) => f.elapsedMs)).toEqual([0, 16, 16, 32]);
    });

    it('動きを減らす設定では 1 枚だけ描き、大きさが変わったときと頼まれたときに描き直す', async () => {
        const { surfaces, frames } = setup({ state: { ...baseState, activity: 'still' } });
        const surface = await surfaces.open();
        const { frames: drawn, draw } = collect();
        surface.onFrame(draw);
        frames.run(0);
        frames.run(16);
        frames.run(32);
        expect(drawn).toHaveLength(1);
        expect(drawn[0]).toMatchObject({ still: true, deltaMs: 0 });

        // ポインタが動いても描かない（動きを減らす）
        surfaces._handlePointer(10, 10);
        frames.run(48);
        expect(drawn).toHaveLength(1);

        surfaces._handleState({ ...baseState, activity: 'still', width: 900 });
        frames.run(64);
        expect(drawn).toHaveLength(2);
        expect(drawn[1]?.width).toBe(900);

        surface.requestFrame();
        frames.run(80);
        frames.run(96);
        expect(drawn).toHaveLength(3);
    });

    it('動いている途中で still になると、止まった 1 枚を描いて止まる', async () => {
        const { surfaces, frames } = setup();
        const surface = await surfaces.open();
        const { frames: drawn, draw } = collect();
        surface.onFrame(draw);
        frames.run(0);
        frames.run(16);
        surfaces._handleState({ ...baseState, activity: 'still' });
        frames.run(32);
        frames.run(48);
        expect(drawn.map((f) => [f.still, f.elapsedMs])).toEqual([
            [false, 0],
            [false, 16],
            [true, 16],
        ]);
    });

    it('Worker に requestAnimationFrame が無ければ Host の tick で回す', async () => {
        const { surfaces } = setup({ frames: false });
        const surface = await surfaces.open();
        const { frames: drawn, draw } = collect();
        surface.onFrame(draw);
        surfaces._handleHostTick(100);
        surfaces._handleHostTick(116);
        expect(drawn.map((f) => f.elapsedMs)).toEqual([0, 16]);
    });

    it('描く関数が投げてもループは止めず、ログは 1 回だけ。ほかの描く関数は呼ぶ', async () => {
        const { surfaces, frames, log } = setup();
        const surface = await surfaces.open();
        const { frames: drawn, draw } = collect();
        surface.onFrame(() => {
            throw new Error('boom');
        });
        surface.onFrame(draw);
        frames.run(0);
        frames.run(16);
        frames.run(32);
        expect(drawn).toHaveLength(3);
        expect(log).toHaveBeenCalledTimes(1);
    });

    it('縮める辺から書く（伸ばす辺を先に書くと、途中の大きさが画素数の上限を超える）', async () => {
        const writes: string[] = [];
        const size = { width: 4000, height: 2000 };
        const canvas = {
            get width() {
                return size.width;
            },
            set width(value: number) {
                writes.push(`w${value}`);
                size.width = value;
            },
            get height() {
                return size.height;
            },
            set height(value: number) {
                writes.push(`h${value}`);
                size.height = value;
            },
        } as unknown as OffscreenCanvas;
        const state = { ...baseState, width: 4000, height: 2000 };
        const surfaces = createSurfaceModule({
            rpc: (async () => ({ canvas, state })) as unknown as RpcFn,
            supported: () => true,
            log: vi.fn(),
        });
        await surfaces.open();
        surfaces._handleState({ ...state, width: 2000, height: 4000 });
        surfaces._handleState({ ...state, width: 3000, height: 3000 });
        // 4000×2000 → 2000×4000 は幅を、2000×4000 → 3000×3000 は高さを先に縮める
        expect(writes).toEqual(['w2000', 'h4000', 'h3000', 'w3000']);
    });

    it('外すと呼ばない。描く関数が無い間の大きさはすぐ合わせる', async () => {
        const { surfaces, frames, size } = setup();
        const surface = await surfaces.open();
        const { frames: drawn, draw } = collect();
        const off = surface.onFrame(draw);
        frames.run(0);
        off();
        frames.run(16);
        expect(drawn).toHaveLength(1);
        surfaces._handleState({ ...baseState, height: 700 });
        expect(size.height).toBe(700);
        expect(frames.pending()).toBe(0);
    });

    it('ポインタは最後に分かったビューポートの座標を、今の面の位置で直す', async () => {
        const { surfaces, frames } = setup();
        const surface = await surfaces.open();
        const { frames: drawn, draw } = collect();
        surface.onFrame(draw);
        surfaces._handlePointer(150, 120);
        frames.run(0);
        // スクロールで面が動いた（ポインタは動いていない）
        surfaces._handleState({ ...baseState, rect: { x: -50, y: 20, width: 400, height: 300 } });
        frames.run(16);
        expect(drawn.map((f) => f.pointer)).toEqual([
            { x: 150, y: 120, inside: true },
            { x: 200, y: 100, inside: true },
        ]);
        expect(surface.pointer).toEqual({ x: 200, y: 100, inside: true });
    });

    it('別の面の状態は混ぜない', async () => {
        const { surfaces } = setup();
        const surface = await surfaces.open();
        surfaces._handleState({ ...baseState, surfaceId: 'other', activity: 'paused' });
        expect(surface.activity).toBe('running');
    });
});
