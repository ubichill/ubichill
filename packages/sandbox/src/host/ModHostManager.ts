/**
 * ModHostManager — 1 つの Sandbox Worker のライフサイクルを管理する usecase 層。
 *
 * 担当:
 *  - Worker の生成 / 初期化 / 破棄
 *  - TICK ループ (rAF / visibility 切替で interval にフォールバック)
 *  - Worker → Host コマンドの受信と HostHandlers への振り分け (capability gate 付き)
 *  - Host → Worker イベント送信 (初期化前はキューに退避)
 *
 * 在籍簿は ModRegistry、DOM 入力共有は SharedInputPool に委譲する。
 * React 非依存。React 環境では @ubichill/react の useModWorker 経由で使う。
 */
import {
    buildAllowedCommands,
    CommandType,
    checkProtocolCompatibility,
    HostEventType,
    type ModGuestCommand,
    type ModHostEvent,
    PROTOCOL_VERSION,
    permissionSubject,
    UbiError,
    UbiErrorCode,
} from '@ubichill/shared';
import {
    acquireSharedInput,
    collectSharedInputFor,
    releaseSharedInput,
    setSharedScrollElement,
} from '@ubichill/ui-renderer';
import { loadModAsset } from './assetLoader';
import { type CapabilityGate, createCapabilityGate, describeDenial } from './capabilityGate';
import {
    type CommandBudget,
    type CommandContext,
    createCommandBudget,
    dispatchCommand,
    exceedsApproxSize,
    MAX_COMMANDS_PER_TICK,
    MAX_EMIT_DATA_BYTES,
    RpcTimeoutError,
    withRpcTimeout,
} from './commandDispatch';
import { CMD_TO_HANDLER } from './commandHandlers';
import { createHostRequests, type HostRequests, transferablesOf } from './hostRequests';
import { getActiveWorkerCount, getWorker, registerWorker, unregisterWorker } from './ModRegistry';
import { isMetricEnabled, reportDiagnostic, reportMetric, reportModLog } from './modDiagnostics';
import { subscribeWorkerTick, unsubscribeWorkerTick } from './SimulationLoop';
import type { HostHandlers, HostSurfaceContext, ModHostManagerOptions } from './types';

/**
 * Host環境でタッチ/ペン等の低精度ポインタが使えるか。mod へ `Ubi.hasCoarsePointer` として伝える。
 * `(pointer: coarse)` は「主ポインタ」だけを見るため、マウスが主ポインタのタッチ対応PC/
 * ハイブリッド端末では false になってしまう。`(any-pointer: coarse)` も併せて見ることで、
 * 「タッチ入力が利用可能か」を判定する（主ポインタがマウスでも仮想パッドを出す）。
 */
function hasCoarsePointer(): boolean {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(pointer: coarse)').matches || window.matchMedia('(any-pointer: coarse)').matches;
}

export class ModHostManager<TPayloadMap extends Record<string, unknown> = Record<string, unknown>> {
    /** 非同期 RPC のタイムアウト (ms)。超過すると RPC エラーとして Worker に返す */
    static RPC_TIMEOUT_MS = 10_000;
    /** eventQueue の最大保持数。超過した場合は古いイベントを破棄する */
    static MAX_QUEUE_SIZE = 100;

    private worker: Worker;
    private handlers: HostHandlers<TPayloadMap>;
    private executionTimer: ReturnType<typeof setTimeout> | null = null;
    private onResourceLimitExceeded?: (reason: string) => void;
    private isInitialized = false;
    /** 初期化前に送ったイベント。移すもの（OffscreenCanvas 等）は一緒に持つ（後から移せないと複製で失敗する）。 */
    private eventQueue: { event: ModHostEvent; transfer: Transferable[] }[] = [];
    /** Worker と同じだけ生きるもの（描く面）の後片付けの合図。destroy で abort する。 */
    private readonly _lifetime = new AbortController();
    /** 今置いてある描く面の後片付けの合図。置き直す・開けなかった・Worker を止めると abort する。 */
    private _surface: AbortController | null = null;
    /** capability ゲート（許可判定を委譲）。 */
    private readonly _gate: CapabilityGate;
    /** on-demand 認可モードか（拒否時のエラーコード区別に使う）。 */
    private readonly _onDemand: boolean;
    /** commandDispatch に渡すコンテキスト（毎コマンド再生成しない）。 */
    private readonly _commandContext: CommandContext<TPayloadMap>;
    private readonly _logPrefix: string;
    private readonly _modId: string;
    private readonly _permissionSubject: string;
    private readonly _instanceKey: string;
    /** 現Tickにホスト側でコマンド処理に要した累積時間 (ms) */
    private _currentTickCommandMs = 0;
    /** 1 tick に受け付けるコマンドの数（tick を回さない Manager は数えない）。 */
    private readonly _budget: CommandBudget;
    /** 実行中の fetch・アセット読み込み（取り消しと破棄時の後片付け用）。 */
    private readonly _requests: HostRequests = createHostRequests();

    private readonly tickEnabled: boolean;
    private readonly _autoInputEnabled: boolean;
    private readonly _filterInputEvents?: (
        events: import('@ubichill/shared').InputFrameEvent[],
    ) => import('@ubichill/shared').InputFrameEvent[];
    /** Tick はワールド共通の SimulationLoop から受け取る（Worker ごとに rAF を持たない）。 */

    /** 1 Tick 分の処理: メトリクス通知 + Worker への Tick 送信。SimulationLoop から呼ばれる。 */
    private _onTick(deltaTime: number): void {
        // メトリクスが有効なときのみ計測・通知
        if (isMetricEnabled()) {
            const metric = {
                modId: this._modId,
                componentInstanceId: getWorker(this._instanceKey)?.componentInstanceId,
                deltaMs: deltaTime,
                commandProcessingMs: this._currentTickCommandMs,
                activeWorkerCount: getActiveWorkerCount(),
                timestamp: performance.now(),
            };
            reportMetric(metric);
            this.handlers.onTickComplete?.(metric);
        }
        this._currentTickCommandMs = 0;
        this._budget.reset();
        this._sendTick(deltaTime);
    }

    constructor(options: ModHostManagerOptions<TPayloadMap>) {
        this.handlers = options.handlers;
        this.onResourceLimitExceeded = options.onResourceLimitExceeded;
        this._modId = options.modId ?? 'unknown';
        this._permissionSubject =
            options.permissionSubject ?? permissionSubject(this._modId.split(':')[0] ?? this._modId);
        this._logPrefix = options.modId ? `[ModSandbox:${options.modId}]` : '[ModSandbox]';
        this._instanceKey = `${this._modId}:${performance.now().toFixed(3)}:${Math.random().toString(36).slice(2)}`;
        registerWorker(this._instanceKey, {
            modId: this._modId,
            componentInstanceId: options.componentInstanceId,
            entityId: options.entityId,
            parentEntityId: options.parentEntityId,
            componentType: options.componentType,
            refs: options.refs ?? (() => []),
            startedAt: performance.now(),
            _sendEvent: (event) => this.sendEvent(event),
        });

        // capability ゲートを構築する。
        // - authorizeCapability あり: on-demand（初回アクセス時にユーザーへ問い合わせ）。
        // - なし: 宣言 capability からの静的 allowlist（capabilities 未指定でも default-deny）。
        this._onDemand = !!options.authorizeCapability;
        this._gate = createCapabilityGate({
            allowedCommands: buildAllowedCommands(options.capabilities),
            authorizeCapability: options.authorizeCapability,
        });

        const assetSource = { modBase: options.modBase, integrity: options.assetIntegrity };
        this._commandContext = {
            handlers: this.handlers,
            withTimeout: (promise, cmdType) => withRpcTimeout(promise, ModHostManager.RPC_TIMEOUT_MS, cmdType),
            senderComponentInstanceId: () => getWorker(this._instanceKey)?.componentInstanceId,
            logPrefix: this._logPrefix,
            openRequest: (id, timeoutMs) => this._requests.open(id, timeoutMs),
            closeRequest: (id) => this._requests.close(id),
            abortRequest: (id) => this._requests.abort(id),
            loadAsset: (path, signal) => loadModAsset(path, assetSource, { signal }),
            claimSurface: () => this._claimSurface(),
        };

        // tickFps は「tick を回すかどうか」の判定にのみ使う。実際の刻みはワールド共通の
        // SimulationLoop が持つので、Worker ごとに間隔を変えることはできない。
        const fps = options.tickFps ?? 60;
        this.tickEnabled = !options.disableAutoTick && fps > 0;
        this._budget = createCommandBudget(this.tickEnabled ? MAX_COMMANDS_PER_TICK : Number.POSITIVE_INFINITY);
        this._autoInputEnabled = this.tickEnabled && !options.disableAutoInput;
        this._filterInputEvents = options.filterInputEvents;

        const maxExecutionTime = options.maxExecutionTime ?? 0;

        // Vite の Worker 検出は new Worker(new URL(...)) の形式でないと機能しない
        // 変数に分離すると .ts がそのままアセットとして data:video/mp2t で埋め込まれてしまう
        this.worker = new Worker(new URL('../worker/sandbox.worker.ts', import.meta.url), { type: 'module' });
        this.worker.addEventListener('message', (e: MessageEvent<ModGuestCommand>) => {
            if (e.data.type === CommandType.CMD_READY) {
                this._checkProtocolVersion(e.data.payload?.protocolVersion ?? 0);
                this.isInitialized = true;
                this.handlers.onReady?.();
                for (const { event, transfer } of this.eventQueue) {
                    this.worker.postMessage(event, transfer);
                }
                this.eventQueue = [];
                return;
            }
            // 初期化失敗: ロード状態は「完了」にして他のエンティティ表示を止めない (graceful degradation)。
            // 失敗した worker は機能しないが、UI のローディングスピナーは止まる。
            if (e.data.type === CommandType.CMD_INIT_FAILED) {
                reportModLog({
                    level: 'error',
                    modId: this._modId,
                    message: `初期化に失敗しました: ${e.data.payload.error}`,
                });
                // 入力を読まない Worker のカーソルが残ると、ほかの Worker の読んだ入力も捨てられなくなる
                if (this._autoInputEnabled) releaseSharedInput(this._instanceKey);
                this.handlers.onInitFailed?.(e.data.payload.error);
                this.handlers.onReady?.(); // ロード終了として扱う (ハングを防ぐ)
                return;
            }
            void this._handleCommand(e);
        });

        this.worker.onerror = (e) => {
            reportModLog({ level: 'error', modId: this._modId, message: `Worker エラー: ${e.message || '詳細不明'}` });
        };

        if (maxExecutionTime > 0) {
            this.executionTimer = setTimeout(() => {
                this._terminateWithReason(`最大実行時間 (${maxExecutionTime}ms) を超過しました`);
            }, maxExecutionTime);
        }

        // EVT_LIFECYCLE_INIT は直接送信（キュー非経由: deadlock防止）
        this.worker.postMessage({
            type: HostEventType.EVT_LIFECYCLE_INIT,
            payload: {
                protocolVersion: PROTOCOL_VERSION,
                code: options.modCode,
                worldId: options.worldId ?? '',
                myUserId: options.myUserId ?? '',
                modId: options.modId,
                componentInstanceId: options.componentInstanceId,
                entityId: options.entityId,
                componentType: options.componentType,
                modBase: options.modBase,
                watchEntityTypes: options.watchEntityTypes,
                initialEntities: options.initialEntities,
                hasCoarsePointer: hasCoarsePointer(),
            },
        });

        // ワールド共通のループへ相乗りする。tick の順序は登録順で確定し、
        // どれか 1 つが例外を投げても他の Worker の時間は止まらない（dispatcher 側で隔離）。
        if (this.tickEnabled) {
            subscribeWorkerTick(this._instanceKey, (deltaMs) => this._onTick(deltaMs));
        }

        if (this._autoInputEnabled) {
            acquireSharedInput(this._instanceKey);
        }
    }

    private _sendTick(deltaTime: number): void {
        if (this.isInitialized) {
            // 入力イベントを Tick より先に送信（UbiSDK 側でキューに積まれ、同 Tick で処理される）
            if (this._autoInputEnabled) {
                const inputEvents =
                    this._filterInputEvents?.(collectSharedInputFor(this._instanceKey)) ??
                    collectSharedInputFor(this._instanceKey);
                if (inputEvents.length > 0) {
                    this.sendEvent({ type: HostEventType.EVT_INPUT, payload: { events: inputEvents } });
                }
            }
            this.sendEvent({ type: HostEventType.EVT_LIFECYCLE_TICK, payload: { deltaTime } });
        }
    }

    /**
     * mod (SDK) が名乗ったプロトコルバージョンを Host の版と突き合わせ、
     * 非互換 / 機能欠落の恐れがあれば診断を出す（開発者が原因に即到達できるように）。
     */
    private _checkProtocolVersion(guestVersion: number): void {
        const result = checkProtocolCompatibility(PROTOCOL_VERSION, guestVersion);
        if (result.level === 'ok') return;
        reportDiagnostic({
            level: result.level === 'incompatible' ? 'error' : 'warn',
            modId: this._modId,
            code: UbiErrorCode.PROTOCOL_VERSION_MISMATCH,
            message: result.message ?? 'プロトコルバージョンが一致しません',
        });
    }

    private _terminateWithReason(reason: string): void {
        console.warn(`${this._logPrefix} リソース制限超過: ${reason}`);
        this.onResourceLimitExceeded?.(reason);
        this.destroy();
    }

    private async _handleCommand(e: MessageEvent<ModGuestCommand>): Promise<void> {
        const command = e.data;
        const { type } = command;
        const id = 'id' in command ? (command as { id?: string }).id : undefined;

        const budget = this._budget.take();
        if (budget !== 'accept') {
            const message = `1 tick に送れるコマンドの上限 (${MAX_COMMANDS_PER_TICK}) を超えた分を捨てました`;
            if (budget === 'drop-first') {
                reportDiagnostic({
                    level: 'warn',
                    modId: this._modId,
                    code: UbiErrorCode.RESOURCE_LIMIT_EXCEEDED,
                    message,
                });
            }
            this._failRpc(id, message, UbiErrorCode.RESOURCE_LIMIT_EXCEEDED);
            return;
        }

        const allowed = this._gate.authorize(type); // 同期・即時（高頻度コマンドでも await なし）
        if (!allowed) {
            const { code, message, capability } = describeDenial(type, this._onDemand);
            reportDiagnostic({
                level: 'warn',
                modId: this._modId,
                code,
                message,
                // 拒否をクリックで許可に変えられるよう、コマンドが属する capability を retry に載せる。
                ...(this._onDemand && capability ? { retry: { subject: this._permissionSubject, capability } } : {}),
            });
            this._failRpc(id, message, code);
            return;
        }

        // 配送先の Worker の数だけ複製するので、大きな data は送らせない
        if (command.type === CommandType.EVENT_EMIT && exceedsApproxSize(command.payload.data, MAX_EMIT_DATA_BYTES)) {
            const message = `イベントの data が上限 (${MAX_EMIT_DATA_BYTES} bytes) を超えたので送りませんでした`;
            reportDiagnostic({
                level: 'warn',
                modId: this._modId,
                code: UbiErrorCode.RESOURCE_LIMIT_EXCEEDED,
                message,
            });
            this._failRpc(id, message, UbiErrorCode.RESOURCE_LIMIT_EXCEEDED);
            return;
        }

        // ハンドラー未接続チェック（接続漏れを早期検知）
        const handlerKey = (CMD_TO_HANDLER as Record<string, keyof HostHandlers>)[type];
        if (handlerKey && !this.handlers[handlerKey]) {
            reportDiagnostic({
                level: 'warn',
                modId: this._modId,
                code: UbiErrorCode.HANDLER_NOT_CONNECTED,
                message: `コマンド ${type} に対するハンドラー ${handlerKey} が未接続です`,
            });
        }

        const _cmdStart = isMetricEnabled() ? performance.now() : 0;
        try {
            // コマンドの振り分けは commandDispatch に委譲（新コマンドはそちらに 1 case 足す）。
            const result = await dispatchCommand(command, this._commandContext);
            if (id) {
                // バイト列はコピーせずに移す（送った後は Host 側から触らない）。
                this._postEvent(
                    { type: HostEventType.EVT_RPC_RESPONSE, id, success: true, data: result },
                    transferablesOf(result),
                );
            }
        } catch (error) {
            if (id) {
                const message = error instanceof Error ? error.message : String(error);
                // タイムアウトは専用エラー型で判別する（メッセージ文字列に依存しない）。
                const errorCode =
                    error instanceof UbiError
                        ? error.code
                        : error instanceof RpcTimeoutError
                          ? UbiErrorCode.RPC_TIMEOUT
                          : UbiErrorCode.RPC_HANDLER_ERROR;
                this.sendEvent({ type: HostEventType.EVT_RPC_RESPONSE, id, success: false, error: message, errorCode });
            }
        } finally {
            if (_cmdStart > 0) {
                this._currentTickCommandMs += performance.now() - _cmdStart;
            }
        }
    }

    /**
     * 描く面を置く権利を取る。置いてある面は常に 1 つで、頼み直されたら前の面を片付けてから置き直す。
     * SDK は開けた面を覚えていて、頼み直すのは前の応答を受け取れなかったとき（Worker 側のタイムアウト・
     * 初期化前のキューからの取りこぼし）だけ。前の面は Worker に届いていないので、断ると二度と開けなくなる。
     */
    private _claimSurface(): { context: HostSurfaceContext; release(): void } {
        this._surface?.abort();
        const surface = new AbortController();
        this._surface = surface;
        if (this._lifetime.signal.aborted) surface.abort();
        const { signal } = surface;
        return {
            context: {
                signal,
                sendState: (state) => {
                    if (!signal.aborted) {
                        this.sendEvent({ type: HostEventType.EVT_SURFACE_STATE, payload: state });
                    }
                },
            },
            release: () => {
                if (this._surface === surface) this._surface = null;
                surface.abort();
            },
        };
    }

    private _failRpc(id: string | undefined, error: string, errorCode: UbiErrorCode): void {
        if (id) this.sendEvent({ type: HostEventType.EVT_RPC_RESPONSE, id, success: false, error, errorCode });
    }

    /**
     * 移すもの（バイト列・OffscreenCanvas）付きで送る。mod の最上位のコードが初期化の完了より前に RPC を呼ぶと、
     * 応答は初期化前に出来上がるので、移すものと一緒にキューに積む。
     */
    private _postEvent(event: ModHostEvent, transfer: Transferable[]): void {
        if (this.isInitialized) {
            this.worker.postMessage(event, transfer);
            return;
        }
        this._enqueue(event, transfer);
    }

    public sendEvent(event: ModHostEvent): void {
        this._postEvent(event, []);
    }

    private _enqueue(event: ModHostEvent, transfer: Transferable[]): void {
        if (this.eventQueue.length >= ModHostManager.MAX_QUEUE_SIZE) {
            // 初期化前に大量イベントが積まれた場合、最も古いものを破棄する
            this.eventQueue.shift();
            reportDiagnostic({
                level: 'warn',
                modId: this._modId,
                code: UbiErrorCode.RESOURCE_LIMIT_EXCEEDED,
                message: `eventQueue が上限 (${ModHostManager.MAX_QUEUE_SIZE}) に達したため古いイベントを破棄しました`,
            });
        }
        this.eventQueue.push({ event, transfer });
    }

    /**
     * ワールドスクロールを供給する要素を SharedInputPool に登録する。
     * GenericModHost が [data-scroll-world] 要素を見つけたときに呼ぶ。
     */
    public setScrollElement(el: Element | null): void {
        if (!this._autoInputEnabled) return;
        setSharedScrollElement(this._instanceKey, el);
    }

    /**
     * Transferable オブジェクト（OffscreenCanvas 等）付きでイベントを送信する。
     * Transferable は所有権が Worker に移るため、送信後は Host 側から使用できない。
     */
    public sendEventWithTransfer(event: ModHostEvent, transfer: Transferable[]): void {
        this._postEvent(event, transfer);
    }

    public destroy(): void {
        if (this.executionTimer) {
            clearTimeout(this.executionTimer);
            this.executionTimer = null;
        }
        unsubscribeWorkerTick(this._instanceKey);
        if (this._autoInputEnabled) {
            releaseSharedInput(this._instanceKey);
        }
        this._requests.abortAll();
        this._lifetime.abort();
        this._surface?.abort();
        this.worker.terminate();
        unregisterWorker(this._instanceKey);
    }
}
