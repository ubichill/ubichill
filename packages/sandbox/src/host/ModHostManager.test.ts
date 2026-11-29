import { CommandType, HostEventType, UbiError, UbiErrorCode } from '@ubichill/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_EMIT_DATA_BYTES } from './commandDispatch';
import { ModHostManager } from './ModHostManager';
import { resetRegistryForTests } from './ModRegistry';
import {
    type ModDiagnostic,
    resetDiagnosticHandler,
    resetDiagnosticThrottleForTests,
    setDiagnosticHandler,
} from './modDiagnostics';
import type { HostHandlers, HostSurfaceContext, ModHostManagerOptions } from './types';

/** Worker の代わり。Host が送ったものを記録し、Worker からのメッセージを流し込める。 */
class FakeWorker {
    static last: FakeWorker | undefined;
    readonly posted: unknown[] = [];
    readonly transfers: unknown[][] = [];
    readonly listeners: Array<(event: MessageEvent) => void> = [];
    onerror: ((event: ErrorEvent) => void) | null = null;
    constructor() {
        FakeWorker.last = this;
    }
    addEventListener(type: string, listener: (event: MessageEvent) => void): void {
        if (type === 'message') this.listeners.push(listener);
    }
    postMessage(message: unknown, transfer: unknown[] = []): void {
        this.posted.push(message);
        this.transfers.push(transfer);
    }
    terminate(): void {}
    send(data: unknown): void {
        for (const listener of this.listeners) listener({ data } as MessageEvent);
    }
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

const managers: ModHostManager[] = [];

function start(options: Partial<ModHostManagerOptions> & { handlers?: HostHandlers } = {}) {
    const manager = new ModHostManager({
        modCode: '',
        modId: 'evil:main',
        disableAutoTick: true,
        handlers: {},
        ...options,
    });
    managers.push(manager);
    const worker = FakeWorker.last;
    if (!worker) throw new Error('Worker を作っていない');
    worker.send({ type: CommandType.CMD_READY, payload: { protocolVersion: 0 } });
    return worker;
}

const rpcResponses = (worker: FakeWorker) =>
    worker.posted.filter((m): m is { type: string; id: string; success: boolean; errorCode?: string; error?: string } =>
        Boolean(m && typeof m === 'object' && (m as { type?: string }).type === HostEventType.EVT_RPC_RESPONSE),
    );

describe('ModHostManager: 許されていないコマンドの拒否', () => {
    const diagnostics: ModDiagnostic[] = [];

    beforeEach(() => {
        vi.stubGlobal('Worker', FakeWorker);
        setDiagnosticHandler((d) => diagnostics.push(d));
    });

    afterEach(() => {
        for (const manager of managers.splice(0)) manager.destroy();
        diagnostics.splice(0);
        resetDiagnosticHandler();
        resetDiagnosticThrottleForTests();
        resetRegistryForTests();
        vi.unstubAllGlobals();
    });

    it('未宣言のコマンドは RPC を失敗で返し、診断に capability を載せる（mod が決めた type は載せない）', async () => {
        const worker = start({ capabilities: [] });
        worker.send({ type: CommandType.NETWORK_FETCH, id: 'r1', payload: { url: 'https://x.example/' } });
        await flush();
        expect(rpcResponses(worker)).toEqual([
            expect.objectContaining({ id: 'r1', success: false, errorCode: UbiErrorCode.CAPABILITY_NOT_DECLARED }),
        ]);
        expect(diagnostics).toHaveLength(1);
        expect(diagnostics[0]).toMatchObject({ modId: 'evil:main', code: UbiErrorCode.CAPABILITY_NOT_DECLARED });
        expect(diagnostics[0]?.message).not.toContain('NETWORK_FETCH');
    });

    it('on-demand で拒否したら、許可に変えられるよう retry に capability を載せる', async () => {
        const worker = start({ authorizeCapability: () => false, capabilities: ['net:fetch'] });
        worker.send({ type: CommandType.NETWORK_FETCH, id: 'r1', payload: { url: 'https://x.example/' } });
        await flush();
        expect(diagnostics).toEqual([
            expect.objectContaining({
                code: UbiErrorCode.CAPABILITY_DENIED,
                retry: { subject: expect.any(String), capability: 'net:fetch' },
            }),
        ]);
    });

    it('type を毎回変えても、診断は 1 回に抑える（トーストを溢れさせない）', async () => {
        const worker = start({ authorizeCapability: () => false });
        for (const i of Array.from({ length: 200 }, (_, n) => n)) {
            worker.send({ type: `BOGUS_${i}_${'x'.repeat(i)}`, id: `r${i}`, payload: {} });
        }
        await flush();
        expect(rpcResponses(worker)).toHaveLength(200);
        expect(diagnostics).toHaveLength(1);
        expect(diagnostics[0]?.message).not.toMatch(/BOGUS/);
        expect(diagnostics[0]).not.toHaveProperty('retry');
    });

    it('EVENT_EMIT の data が上限を超えたら配送せず、1 回だけ診断を出す', async () => {
        const onEventEmit = vi.fn();
        const worker = start({ capabilities: ['event:emit'], handlers: { onEventEmit } });
        const emit = (data: unknown) =>
            worker.send({ type: CommandType.EVENT_EMIT, payload: { type: 't', data, scope: 'world' } });
        emit({ x: 1, y: 2, speed: 320 });
        emit({ blob: 'x'.repeat(MAX_EMIT_DATA_BYTES + 1) });
        emit({ bytes: new Uint8Array(MAX_EMIT_DATA_BYTES + 1) });
        await flush();
        expect(onEventEmit).toHaveBeenCalledTimes(1);
        expect(onEventEmit).toHaveBeenCalledWith(
            't',
            { x: 1, y: 2, speed: 320 },
            { scope: 'world' },
            undefined,
            undefined,
        );
        expect(diagnostics).toEqual([expect.objectContaining({ code: UbiErrorCode.RESOURCE_LIMIT_EXCEEDED })]);
    });
});

describe('ModHostManager: 描く面', () => {
    class FakeOffscreenCanvas {}
    const state = {
        surfaceId: 's1',
        width: 200,
        height: 100,
        cssWidth: 100,
        cssHeight: 50,
        rect: { x: 0, y: 0, width: 100, height: 50 },
        activity: 'running' as const,
    };

    beforeEach(() => {
        vi.stubGlobal('Worker', FakeWorker);
        vi.stubGlobal('OffscreenCanvas', FakeOffscreenCanvas);
    });

    afterEach(() => {
        for (const manager of managers.splice(0)) manager.destroy();
        resetRegistryForTests();
        vi.unstubAllGlobals();
    });

    const open = (id: string) => ({ type: CommandType.SURFACE_OPEN, id, payload: {} });

    it('初期化の前に開いても、OffscreenCanvas を移すものとして積み、READY の後に一緒に送る', async () => {
        const canvas = new FakeOffscreenCanvas();
        const manager = new ModHostManager({
            modCode: '',
            modId: 'sky:starry',
            disableAutoTick: true,
            capabilities: ['surface:draw'],
            handlers: { onSurfaceOpen: () => ({ canvas: canvas as OffscreenCanvas, state }) },
        });
        managers.push(manager);
        const worker = FakeWorker.last as FakeWorker;
        // mod の最上位のコードが open() を呼ぶと、READY より先に届く
        worker.send(open('r1'));
        await flush();
        expect(rpcResponses(worker)).toEqual([]);

        worker.send({ type: CommandType.CMD_READY, payload: { protocolVersion: 8 } });
        const index = worker.posted.findIndex((m) => (m as { id?: string }).id === 'r1');
        expect(worker.posted[index]).toMatchObject({ success: true, data: { canvas, state } });
        expect(worker.transfers[index]).toEqual([canvas]);
    });

    it('頼み直されたら前の面を片付けてから置き直す（応答を受け取り損ねた open() を開き直せる。面は常に 1 つ）', async () => {
        const contexts: HostSurfaceContext[] = [];
        const onSurfaceOpen = vi.fn((context: HostSurfaceContext) => {
            // 置き直すときは、新しい面を置く前に前の面が片付いている
            expect(contexts.every((previous) => previous.signal.aborted)).toBe(true);
            contexts.push(context);
            return { canvas: new FakeOffscreenCanvas() as OffscreenCanvas, state };
        });
        const worker = start({ capabilities: ['surface:draw'], handlers: { onSurfaceOpen } });
        worker.send(open('r1'));
        worker.send(open('r2'));
        await flush();
        expect(onSurfaceOpen).toHaveBeenCalledTimes(2);
        expect(rpcResponses(worker)).toEqual([
            expect.objectContaining({ id: 'r1', success: true }),
            expect.objectContaining({ id: 'r2', success: true }),
        ]);
        const [first, second] = contexts;
        expect(first?.signal.aborted).toBe(true);
        expect(second?.signal.aborted).toBe(false);

        // 片付けた面の状態は送らない
        first?.sendState({ ...state, activity: 'paused' });
        second?.sendState({ ...state, width: 300 });
        const surfaceEvents = worker.posted.filter((m) => (m as { type?: string }).type === 'EVT_SURFACE_STATE');
        expect(surfaceEvents).toEqual([{ type: 'EVT_SURFACE_STATE', payload: { ...state, width: 300 } }]);

        for (const manager of managers.splice(0)) manager.destroy();
        expect(second?.signal.aborted).toBe(true);
    });

    it('Host が開けなかった（例外）ときは権利を返し、次の open() で開ける', async () => {
        const opened = { count: 0 };
        const onSurfaceOpen = vi.fn(() => {
            opened.count += 1;
            if (opened.count === 1) throw new Error('まだ置く場所がない');
            return { canvas: new FakeOffscreenCanvas() as OffscreenCanvas, state };
        });
        const worker = start({ capabilities: ['surface:draw'], handlers: { onSurfaceOpen } });
        worker.send(open('r1'));
        await flush();
        worker.send(open('r2'));
        await flush();
        expect(onSurfaceOpen).toHaveBeenCalledTimes(2);
        expect(rpcResponses(worker)).toEqual([
            expect.objectContaining({ id: 'r1', success: false, errorCode: UbiErrorCode.RPC_HANDLER_ERROR }),
            expect.objectContaining({ id: 'r2', success: true }),
        ]);
    });

    it('Host が今だけ置けないと断った code（RPC_HANDLER_ERROR）はそのまま返し、開けなかった面の signal も片付ける', async () => {
        const contexts: HostSurfaceContext[] = [];
        const onSurfaceOpen = vi.fn((context: HostSurfaceContext) => {
            contexts.push(context);
            throw new UbiError(UbiErrorCode.RPC_HANDLER_ERROR, '描く面を置く場所がまだありません');
        });
        const worker = start({ capabilities: ['surface:draw'], handlers: { onSurfaceOpen } });
        worker.send(open('r1'));
        await flush();
        expect(rpcResponses(worker)).toEqual([
            expect.objectContaining({ id: 'r1', success: false, errorCode: UbiErrorCode.RPC_HANDLER_ERROR }),
        ]);
        expect(contexts[0]?.signal.aborted).toBe(true);
    });

    it('surface:draw を宣言していなければ開かせない', async () => {
        const onSurfaceOpen = vi.fn();
        const worker = start({ capabilities: ['ui:render'], handlers: { onSurfaceOpen } });
        worker.send(open('r1'));
        await flush();
        expect(onSurfaceOpen).not.toHaveBeenCalled();
        expect(rpcResponses(worker)).toEqual([
            expect.objectContaining({ success: false, errorCode: UbiErrorCode.CAPABILITY_NOT_DECLARED }),
        ]);
    });

    it('描く面に対応していない Host は UNSUPPORTED_FEATURE で断る', async () => {
        const worker = start({ capabilities: ['surface:draw'] });
        worker.send(open('r1'));
        await flush();
        expect(rpcResponses(worker)).toEqual([
            expect.objectContaining({ success: false, errorCode: UbiErrorCode.UNSUPPORTED_FEATURE }),
        ]);
    });

    it('Worker を止めると面の signal が abort し、その後の状態は送らない', async () => {
        const contexts: HostSurfaceContext[] = [];
        const worker = start({
            capabilities: ['surface:draw'],
            handlers: {
                onSurfaceOpen: (context) => {
                    contexts.push(context);
                    return { canvas: new FakeOffscreenCanvas() as OffscreenCanvas, state };
                },
            },
        });
        worker.send(open('r1'));
        await flush();
        const [context] = contexts;
        context?.sendState({ ...state, activity: 'paused' });
        const surfaceEvents = () => worker.posted.filter((m) => (m as { type?: string }).type === 'EVT_SURFACE_STATE');
        expect(surfaceEvents()).toEqual([{ type: 'EVT_SURFACE_STATE', payload: { ...state, activity: 'paused' } }]);

        for (const manager of managers.splice(0)) manager.destroy();
        expect(context?.signal.aborted).toBe(true);
        context?.sendState(state);
        expect(surfaceEvents()).toHaveLength(1);
    });
});
