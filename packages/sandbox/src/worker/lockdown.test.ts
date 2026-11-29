import vm from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import { CODEGEN_FORBIDDEN_MESSAGE, findLockdownLeaks, lockdownGlobalScope } from './lockdown';
import { markSurfaceCanvas } from './surfaceCanvasLimit';

/**
 * ブラウザの Worker と同じく、fetch 等を self ではなくプロトタイプ側に置いた偽の self を別 realm に作る。
 * 封鎖は不可逆（組み込みの constructor も書き換える）なので、テストごとに realm を作り直す。
 */
function createWorkerRealm() {
    const context = vm.createContext({});
    const realm = vm.runInContext(
        `(() => {
            const calls = [];
            const posted = [];
            const method = (fn) => ({ value: fn, writable: true, enumerable: true, configurable: true });
            const getter = (fn) => ({ get: fn, enumerable: true, configurable: true });
            const eventTargetPrototype = { addEventListener() {} };
            const workerGlobalScopePrototype = Object.create(eventTargetPrototype, {
                fetch: method(function fetch(url) { calls.push('fetch:' + url); return 'network'; }),
                importScripts: method(function importScripts() { calls.push('importScripts'); }),
                caches: getter(function () { return { open() { calls.push('caches'); } }; }),
                indexedDB: getter(function () { return { open() {} }; }),
                navigator: getter(function () { return { sendBeacon() { calls.push('beacon'); } }; }),
                fonts: getter(function () { return {}; }),
                setTimeout: method(function setTimeout(handler, _ms, ...args) {
                    calls.push(typeof handler === 'function' ? handler(...args) : 'eval:' + handler);
                    return 1;
                }),
                setInterval: method(function setInterval(handler) {
                    calls.push(typeof handler === 'function' ? 'interval' : 'eval:' + handler);
                    return 2;
                }),
            });
            const dedicatedPrototype = Object.create(workerGlobalScopePrototype, {
                postMessage: method(function postMessage(message) { posted.push(message); }),
            });
            const scope = Object.create(dedicatedPrototype);
            scope.XMLHttpRequest = function XMLHttpRequest() {};
            scope.WebSocket = function WebSocket() {};
            scope.BroadcastChannel = function BroadcastChannel() {};
            scope.Function = Function;
            scope.eval = eval;
            // GPU の名前を返す偽の WebGL（WebGL2 も同じ形で、プロトタイプは別）。canvas を渡して作る
            const makeWebGl = (label) => {
                function Context(canvas) {
                    this._canvas = canvas;
                }
                Object.defineProperty(Context.prototype, 'canvas', {
                    get() { return this._canvas; },
                    enumerable: false,
                    configurable: true,
                });
                Context.prototype.drawingBufferStorage = function drawingBufferStorage(format, width, height) {
                    calls.push(label + ':buffer:' + format + ':' + width + 'x' + height);
                };
                Context.prototype.getExtension = function getExtension(name) {
                    calls.push(label + ':ext:' + name);
                    return { name };
                };
                Context.prototype.getSupportedExtensions = function getSupportedExtensions() {
                    return ['OES_texture_float', 'WEBGL_debug_renderer_info', 'webgl_debug_shaders'];
                };
                Context.prototype.getParameter = function getParameter(pname) {
                    if (pname === 0x9245) return 'NVIDIA Corporation';
                    if (pname === 0x9246) return 'NVIDIA GeForce RTX 4090';
                    if (pname === 0x1f01) return 'ANGLE (NVIDIA GeForce RTX 4090)';
                    return 'param:' + pname;
                };
                return Context;
            };
            scope.WebGLRenderingContext = makeWebGl('gl1');
            scope.WebGL2RenderingContext = makeWebGl('gl2');
            // 大きさを持つ偽の OffscreenCanvas（数でない値は本物と同じく TypeError）
            function OffscreenCanvas(width, height) {
                this._w = width;
                this._h = height;
            }
            const size = (field) => ({
                get() { return this[field]; },
                set(value) {
                    const n = Number(value);
                    if (!Number.isFinite(n) || n < 0) throw new TypeError('EnforceRange');
                    this[field] = Math.trunc(n);
                },
                enumerable: true,
                configurable: true,
            });
            Object.defineProperties(OffscreenCanvas.prototype, { width: size('_w'), height: size('_h') });
            scope.OffscreenCanvas = OffscreenCanvas;
            const functionPrototypes = [
                Object.getPrototypeOf(function () {}),
                Object.getPrototypeOf(async function () {}),
                Object.getPrototypeOf(function* () {}),
                Object.getPrototypeOf(async function* () {}),
            ];
            return { scope, calls, posted, functionPrototypes, workerGlobalScopePrototype, dedicatedPrototype };
        })()`,
        context,
    ) as {
        scope: Record<string, unknown>;
        calls: unknown[];
        posted: unknown[];
        functionPrototypes: object[];
        workerGlobalScopePrototype: Record<string, unknown>;
        dedicatedPrototype: Record<string, unknown>;
    };
    const run = (code: string): unknown => vm.runInContext(code, context);
    return { ...realm, run };
}

const CANVAS_LIMITS = { maxDimension: 8192, maxPixels: 3840 * 2160 };

function lockdown(realm: ReturnType<typeof createWorkerRealm>, postMessageStub = vi.fn()) {
    lockdownGlobalScope(realm.scope, {
        postMessageStub,
        functionPrototypes: realm.functionPrototypes,
        canvasLimits: CANVAS_LIMITS,
    });
    return postMessageStub;
}

describe('lockdownGlobalScope', () => {
    it('プロトタイプ側の fetch を self 経由でもプロトタイプ経由でも呼べなくする', () => {
        const realm = createWorkerRealm();
        lockdown(realm);

        expect(realm.scope.fetch).toBeUndefined();
        expect(Object.getPrototypeOf(realm.scope).fetch).toBeUndefined();
        expect(realm.workerGlobalScopePrototype.fetch).toBeUndefined();
        expect(realm.calls).toEqual([]);
    });

    it('getter で提供される caches / navigator / indexedDB を、ディスクリプタごと取り除く', () => {
        const realm = createWorkerRealm();
        lockdown(realm);

        for (const key of ['caches', 'navigator', 'indexedDB', 'fonts']) {
            const descriptor = Object.getOwnPropertyDescriptor(realm.workerGlobalScopePrototype, key);
            expect(descriptor?.get, key).toBeUndefined();
            expect(descriptor?.value, key).toBeUndefined();
        }
    });

    it('封鎖後に再定義・再代入しても入口は戻らない', () => {
        const realm = createWorkerRealm();
        lockdown(realm);

        expect(() =>
            Object.defineProperty(realm.workerGlobalScopePrototype, 'fetch', { value: () => 'again' }),
        ).toThrow(TypeError);
        expect(() => realm.run('"use strict"; Object.getPrototypeOf(Object.getPrototypeOf(this))')).not.toThrow();
        expect(() => {
            realm.scope.XMLHttpRequest = () => 'again';
        }).toThrow(TypeError);
        expect(realm.scope.XMLHttpRequest).toBeUndefined();
    });

    it('存在しない入口を新たに生やさない', () => {
        const realm = createWorkerRealm();
        lockdown(realm);

        expect(Object.getOwnPropertyNames(realm.scope)).not.toContain('WebTransport');
        expect(Object.getOwnPropertyNames(realm.workerGlobalScopePrototype)).not.toContain('WebTransport');
    });

    it('self.postMessage は警告用の関数に、プロトタイプの postMessage は undefined にする', () => {
        const realm = createWorkerRealm();
        const stub = lockdown(realm);

        (realm.scope.postMessage as (m: unknown) => void)('raw');
        expect(stub).toHaveBeenCalledWith('raw');
        expect(realm.dedicatedPrototype.postMessage).toBeUndefined();
        expect(realm.posted).toEqual([]);
    });

    it('Function と eval は呼ぶと EvalError を投げ、instanceof Function は壊さない', () => {
        const realm = createWorkerRealm();
        lockdown(realm);
        const FunctionStub = realm.scope.Function as new (...args: string[]) => unknown;

        expect(() => new FunctionStub('return 1')).toThrow(CODEGEN_FORBIDDEN_MESSAGE);
        expect(() => (realm.scope.eval as (code: string) => unknown)('1')).toThrow(EvalError);
        expect(realm.run('(function () {})') instanceof FunctionStub).toBe(true);
    });

    it('関数の constructor 経由のコード生成（通常・async・generator・async generator）を塞ぐ', () => {
        const realm = createWorkerRealm();
        lockdown(realm);

        expect(() => realm.run('(() => {}).constructor("return 1")')).toThrow(CODEGEN_FORBIDDEN_MESSAGE);
        expect(() => realm.run('(async () => {}).constructor("return 1")')).toThrow(EvalError);
        expect(() => realm.run('(function* () {}).constructor("yield 1")')).toThrow(EvalError);
        expect(() => realm.run('(async function* () {}).constructor("yield 1")')).toThrow(EvalError);
        expect(() => realm.run('Reflect.construct((() => {}).constructor, ["return 1"])')).toThrow(EvalError);
        expect(realm.run('(() => {}).constructor.name')).toBe('Function');
    });

    it('文字列のタイマーは拒否し、関数のタイマーは引数ごとそのまま通す', () => {
        const realm = createWorkerRealm();
        lockdown(realm);
        const setTimeoutFn = realm.scope.setTimeout as (...args: unknown[]) => unknown;
        const setIntervalFn = realm.scope.setInterval as (...args: unknown[]) => unknown;

        expect(() => setTimeoutFn('fetch("/api")', 0)).toThrow(EvalError);
        expect(() => setIntervalFn('1', 0)).toThrow(EvalError);
        expect(setTimeoutFn((a: number, b: number) => a + b, 0, 2, 3)).toBe(1);
        expect(realm.calls).toEqual([5]);
    });

    it('プロトタイプに残った元のタイマーを直接呼んでも文字列は評価されない', () => {
        const realm = createWorkerRealm();
        lockdown(realm);
        const protoSetTimeout = realm.workerGlobalScopePrototype.setTimeout as (...args: unknown[]) => unknown;

        expect(() => protoSetTimeout.call(realm.scope, 'evil()', 0)).toThrow(EvalError);
        expect(realm.calls).toEqual([]);
    });
});

describe('lockdownGlobalScope: WebGL から端末を見分けさせない', () => {
    type FakeGl = Record<string, (...args: unknown[]) => unknown>;
    const contexts = (realm: ReturnType<typeof createWorkerRealm>): FakeGl[] =>
        ['WebGLRenderingContext', 'WebGL2RenderingContext'].map((name) => {
            const Context = realm.scope[name] as new () => FakeGl;
            return new Context();
        });

    it('GPU の名前の拡張は、大文字小文字や toString を持つオブジェクトでも取れない', () => {
        const realm = createWorkerRealm();
        lockdown(realm);
        for (const gl of contexts(realm)) {
            expect(gl.getExtension?.('WEBGL_debug_renderer_info')).toBeNull();
            expect(gl.getExtension?.('webgl_DEBUG_renderer_INFO')).toBeNull();
            expect(gl.getExtension?.('WEBGL_debug_shaders')).toBeNull();
            expect(gl.getExtension?.(realm.run(`({ toString: () => 'WEBGL_debug_renderer_info' })`))).toBeNull();
        }
        expect(realm.calls).toEqual([]);
    });

    it('ほかの拡張はそのまま渡す（描くのに要るものは削らない）', () => {
        const realm = createWorkerRealm();
        lockdown(realm);
        const [gl] = contexts(realm);
        expect(gl?.getExtension?.('OES_texture_float')).toEqual({ name: 'OES_texture_float' });
        expect(gl?.getSupportedExtensions?.()).toEqual(['OES_texture_float']);
    });

    it('GPU の名前の定数は数値で直接引いても、2^32 足しても、文字列でも null', () => {
        const realm = createWorkerRealm();
        lockdown(realm);
        for (const gl of contexts(realm)) {
            expect(gl.getParameter?.(0x9245)).toBeNull();
            expect(gl.getParameter?.(0x9246)).toBeNull();
            expect(gl.getParameter?.(0x9246 + 2 ** 32)).toBeNull();
            expect(gl.getParameter?.('37446')).toBeNull();
            expect(gl.getParameter?.(0x1f01)).toBe('WebKit WebGL');
            expect(gl.getParameter?.(0x0d33)).toBe('param:3379');
        }
    });

    it('差し替えたメソッドは書き戻せない', () => {
        const realm = createWorkerRealm();
        lockdown(realm);
        const prototype = (realm.scope.WebGLRenderingContext as { prototype: object }).prototype;
        expect(Reflect.set(prototype, 'getParameter', () => 'leak')).toBe(false);
        expect(Reflect.defineProperty(prototype, 'getExtension', { value: () => 'leak' })).toBe(false);
        const [gl] = contexts(realm);
        expect(gl?.getParameter?.(0x9246)).toBeNull();
        expect(gl?.getExtension?.('WEBGL_debug_renderer_info')).toBeNull();
    });

    it('WebGL1・WebGL2 が共通の親にメソッドを持つ realm（古い WebKit）でも、封鎖は落ちずに親を 1 回だけ差し替える', () => {
        const realm = createWorkerRealm();
        const gl1 = realm.scope.WebGLRenderingContext as { prototype: Record<string, unknown> };
        const gl2 = realm.scope.WebGL2RenderingContext as { prototype: Record<string, unknown> };
        // 親（WebGLRenderingContextBase）にメソッドを移し、両方のプロトタイプの親にする
        const base = { ...gl1.prototype };
        for (const key of Object.keys(base)) {
            delete gl1.prototype[key];
            delete gl2.prototype[key];
        }
        Object.setPrototypeOf(gl1.prototype, base);
        Object.setPrototypeOf(gl2.prototype, base);

        expect(() => lockdown(realm)).not.toThrow();
        expect(findLockdownLeaks(realm.scope, realm.functionPrototypes)).toEqual([]);
        for (const gl of contexts(realm)) {
            expect(gl.getParameter?.(0x9246)).toBeNull();
            expect(gl.getExtension?.('WEBGL_debug_renderer_info')).toBeNull();
        }
    });

    it('WebGL の無い Worker でも封鎖は通る', () => {
        const realm = createWorkerRealm();
        delete realm.scope.WebGLRenderingContext;
        delete realm.scope.WebGL2RenderingContext;
        lockdown(realm);
        expect(findLockdownLeaks(realm.scope, realm.functionPrototypes)).toEqual([]);
    });
});

describe('lockdownGlobalScope: 描く面の canvas の大きさの上限', () => {
    type FakeCanvas = { width: number; height: number };
    type FakeGl = { drawingBufferStorage(format: number, width: number, height: number): void };
    type Realm = ReturnType<typeof createWorkerRealm>;
    const RGBA8 = 0x8058;
    const canvas = (realm: Realm, width: number, height: number): FakeCanvas => {
        const OffscreenCanvas = realm.scope.OffscreenCanvas as new (w: number, h: number) => FakeCanvas;
        return new OffscreenCanvas(width, height);
    };
    /** Host から移された描く面の canvas（sandbox.worker.ts が SURFACE_OPEN の応答で覚えるのと同じ）。 */
    const surfaceCanvas = (realm: Realm, width: number, height: number): FakeCanvas => {
        const c = canvas(realm, width, height);
        markSurfaceCanvas(c);
        return c;
    };
    const context = (realm: Realm, name: string, target: FakeCanvas): FakeGl => {
        const Context = realm.scope[name] as new (canvas: FakeCanvas) => FakeGl;
        return new Context(target);
    };

    it('1 辺の上限を超える値は上限にする', () => {
        const realm = createWorkerRealm();
        lockdown(realm);
        const c = surfaceCanvas(realm, 64, 1);
        c.width = 16384;
        expect(c.width).toBe(CANVAS_LIMITS.maxDimension);
    });

    it('両辺を大きくしても、画素数は上限に収まる（後から伸ばした辺を切り詰める）', () => {
        const realm = createWorkerRealm();
        lockdown(realm);
        const c = surfaceCanvas(realm, 64, 32);
        c.width = 16384;
        c.height = 16384;
        expect(c.width * c.height).toBeLessThanOrEqual(CANVAS_LIMITS.maxPixels);
        expect(c.width).toBeLessThanOrEqual(CANVAS_LIMITS.maxDimension);
    });

    it('上限の中の値・縮める値・文字列の数はそのまま通す', () => {
        const realm = createWorkerRealm();
        lockdown(realm);
        const c = surfaceCanvas(realm, 1, 1);
        c.width = 3840;
        c.height = 2160;
        expect([c.width, c.height]).toEqual([3840, 2160]);
        (c as { width: unknown }).width = '640';
        c.height = 0;
        expect([c.width, c.height]).toEqual([640, 0]);
    });

    it('数でない・負の値は元のとおり TypeError（黙って上限にしない）', () => {
        const realm = createWorkerRealm();
        lockdown(realm);
        for (const c of [surfaceCanvas(realm, 1, 1), canvas(realm, 1, 1)]) {
            // 偽の setter は別の realm の TypeError を投げるので、メッセージで見る
            expect(() => {
                c.width = Number.NaN;
            }).toThrow('EnforceRange');
            expect(() => {
                c.height = -1;
            }).toThrow('EnforceRange');
        }
    });

    it('mod が自分で作った canvas には上限をかけず、書く順で大きさが変わらない', () => {
        const realm = createWorkerRealm();
        lockdown(realm);
        const widthFirst = canvas(realm, 1, 1);
        widthFirst.width = 4096;
        widthFirst.height = 4096;
        const heightFirst = canvas(realm, 1, 1);
        heightFirst.height = 4096;
        heightFirst.width = 4096;
        expect([widthFirst.width, widthFirst.height]).toEqual([4096, 4096]);
        expect([heightFirst.width, heightFirst.height]).toEqual([4096, 4096]);
        widthFirst.width = 16384;
        expect(widthFirst.width).toBe(16384);
    });

    it('差し替えた setter は書き戻せない', () => {
        const realm = createWorkerRealm();
        lockdown(realm);
        const prototype = (realm.scope.OffscreenCanvas as { prototype: object }).prototype;
        expect(Reflect.defineProperty(prototype, 'width', { set: () => {} })).toBe(false);
        const c = surfaceCanvas(realm, 1, 1);
        c.width = 100_000;
        expect(c.width).toBe(CANVAS_LIMITS.maxDimension);
    });

    it('描く面の drawingBufferStorage は、WebGL1・WebGL2 とも両辺を縦横比を保って上限に抑える', () => {
        const realm = createWorkerRealm();
        lockdown(realm);
        const surface = surfaceCanvas(realm, 64, 32);
        for (const name of ['WebGLRenderingContext', 'WebGL2RenderingContext']) {
            const gl = context(realm, name, surface);
            gl.drawingBufferStorage(RGBA8, 4096, 4096);
            gl.drawingBufferStorage(RGBA8, 640, 360);
        }
        expect(realm.calls).toEqual([
            'gl1:buffer:32856:2880x2880',
            'gl1:buffer:32856:640x360',
            'gl2:buffer:32856:2880x2880',
            'gl2:buffer:32856:640x360',
        ]);
    });

    it('drawingBufferStorage は GLsizei に直してから比べる（2^32 を足した値・引いた値で上限をすり抜けない）', () => {
        const realm = createWorkerRealm();
        lockdown(realm);
        const gl = context(realm, 'WebGL2RenderingContext', surfaceCanvas(realm, 64, 32));
        gl.drawingBufferStorage(RGBA8, 2 ** 32 + 100_000, 16);
        gl.drawingBufferStorage(RGBA8, -(2 ** 32) + 100_000, 16);
        gl.drawingBufferStorage(RGBA8, -1, 16);
        expect(realm.calls).toEqual([
            'gl2:buffer:32856:8192x16',
            'gl2:buffer:32856:8192x16',
            // 負の値は元の関数に任せる（INVALID_VALUE）
            'gl2:buffer:32856:-1x16',
        ]);
    });

    it('自分で作った canvas の drawingBufferStorage はそのまま通す', () => {
        const realm = createWorkerRealm();
        lockdown(realm);
        context(realm, 'WebGL2RenderingContext', canvas(realm, 1, 1)).drawingBufferStorage(RGBA8, 4096, 4096);
        expect(realm.calls).toEqual(['gl2:buffer:32856:4096x4096']);
    });

    it('描く面かどうかは封鎖の時点の canvas の getter で見る（mod が後から canvas を偽っても抑える）', () => {
        const realm = createWorkerRealm();
        lockdown(realm);
        const loose = canvas(realm, 1, 1);
        const gl = context(realm, 'WebGL2RenderingContext', surfaceCanvas(realm, 64, 32));
        Object.defineProperty(gl, 'canvas', { get: () => loose });
        const prototype = (realm.scope.WebGL2RenderingContext as { prototype: object }).prototype;
        Object.defineProperty(prototype, 'canvas', { get: () => loose });
        gl.drawingBufferStorage(RGBA8, 4096, 4096);
        expect(realm.calls).toEqual(['gl2:buffer:32856:2880x2880']);
    });

    it('差し替えた drawingBufferStorage は書き戻せない', () => {
        const realm = createWorkerRealm();
        lockdown(realm);
        const prototype = (realm.scope.WebGL2RenderingContext as { prototype: object }).prototype;
        expect(Reflect.set(prototype, 'drawingBufferStorage', () => {})).toBe(false);
        context(realm, 'WebGL2RenderingContext', surfaceCanvas(realm, 64, 32)).drawingBufferStorage(RGBA8, 8192, 8192);
        expect(realm.calls).toEqual(['gl2:buffer:32856:2880x2880']);
    });
});

describe('findLockdownLeaks', () => {
    it('封鎖前の入口を列挙し、封鎖後は空になる', () => {
        const realm = createWorkerRealm();
        const before = findLockdownLeaks(realm.scope, realm.functionPrototypes);
        expect(before).toEqual(
            expect.arrayContaining([
                'fetch',
                'caches',
                'navigator',
                'XMLHttpRequest',
                'constructor#0',
                'eval',
                'webgl:getExtension',
                'webgl:getParameter',
                'webgl:drawingBufferStorage',
                'canvas:width',
                'canvas:height',
            ]),
        );

        lockdown(realm);
        expect(findLockdownLeaks(realm.scope, realm.functionPrototypes)).toEqual([]);
    });

    it('変更できない入口があると封鎖は失敗し、残った入口も報告される', () => {
        const realm = createWorkerRealm();
        Object.defineProperty(realm.workerGlobalScopePrototype, 'WebSocketStream', {
            value: () => 'stream',
            writable: false,
            configurable: false,
        });

        expect(() => lockdown(realm)).toThrow(TypeError);
        expect(findLockdownLeaks(realm.scope, realm.functionPrototypes)).toContain('WebSocketStream');
    });
});
