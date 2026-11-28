/**
 * Sandbox Worker のグローバル封鎖。
 *
 * ブラウザの Worker では `fetch` などが `self` 自身ではなく `WorkerGlobalScope.prototype` に載っている。
 * `self` だけを上書きしても `Object.getPrototypeOf(self).fetch.call(self, url)` で素通りできるため、
 * プロトタイプチェーンの全段から取り除く。
 *
 * 文字列からのコード生成（eval / Function / 関数の constructor / 文字列タイマー）も塞ぐ。
 * 動的なコードが必要な mod は、WASM 上のインタプリタ（QuickJS 等）で実行する。
 *
 * 対象のオブジェクトと組み込みのプロトタイプは引数で受け取る（別 realm で検証できるようにするため）。
 */

/** 通信・永続化・スクリプト読み込み・他コンテキストとの通信の入口。すべて Host の Ubi API を経由させる。 */
export const BLOCKED_GLOBALS = [
    'fetch',
    'XMLHttpRequest',
    'WebSocket',
    'WebSocketStream',
    'WebTransport',
    'EventSource',
    'importScripts',
    'Worker',
    'SharedWorker',
    'BroadcastChannel',
    'indexedDB',
    'caches',
    'localStorage',
    'sessionStorage',
    'cookieStore',
    'requestFileSystem',
    'webkitRequestFileSystem',
    'webkitRequestFileSystemSync',
    'webkitResolveLocalFileSystemURL',
    'webkitResolveLocalFileSystemSyncURL',
    'FontFace',
    'fonts',
    'navigator',
] as const;

const TIMER_GLOBALS = ['setTimeout', 'setInterval'] as const;

/**
 * 端末（GPU とドライバ）を見分けられる WebGL の拡張。描くのに要らないので、Worker からは無いことにする。
 * `WEBGL_debug_shaders` は変換後のシェーダーから描画の裏側（D3D・Metal など）が分かる。
 */
export const CONCEALED_WEBGL_EXTENSIONS = ['WEBGL_debug_renderer_info', 'WEBGL_debug_shaders'] as const;

/** 拡張が無くても数値で直接引ける、GPU の名前の定数（UNMASKED_VENDOR_WEBGL / UNMASKED_RENDERER_WEBGL）。 */
const UNMASKED_PARAMETERS = new Set([0x9245, 0x9246]);
/**
 * VENDOR / RENDERER。Chrome・Safari は既に一般的な値を返すが、ブラウザによっては実際の名前に近い値を返すので、
 * どこでも同じ値にそろえる（Chrome の値）。
 */
const GENERIC_PARAMETERS = new Map<number, string>([
    [0x1f00, 'WebKit'],
    [0x1f01, 'WebKit WebGL'],
]);
const WEBGL_CONTEXTS = ['WebGLRenderingContext', 'WebGL2RenderingContext'] as const;
const WEBGL_GUARDED_METHODS = ['getExtension', 'getSupportedExtensions', 'getParameter'] as const;
const concealedExtensions = new Set(CONCEALED_WEBGL_EXTENSIONS.map((name) => name.toLowerCase()));
/** 差し替えた WebGL のメソッド。封鎖が効いているかをここで確かめる。 */
const gpuGuards = new WeakSet<object>();

const CANVAS_SIZE_KEYS = ['width', 'height'] as const;
/** 差し替えた OffscreenCanvas の width / height の setter。 */
const canvasGuards = new WeakSet<object>();

/** OffscreenCanvas の大きさの上限（描く面の上限と同じ値を渡す）。 */
export interface CanvasLimits {
    readonly maxDimension: number;
    readonly maxPixels: number;
}

export const CODEGEN_FORBIDDEN_MESSAGE =
    '[Sandbox] 文字列からのコード生成は禁止されています。動的なコードは WASM 上の VM で実行してください。';

/** 関数系の組み込みプロトタイプ（Function / AsyncFunction / GeneratorFunction / AsyncGeneratorFunction）。 */
export type FunctionPrototypes = readonly object[];

/** この realm の関数系プロトタイプ。 */
export function currentFunctionPrototypes(): FunctionPrototypes {
    return [
        Object.getPrototypeOf(() => {}),
        Object.getPrototypeOf(async () => {}),
        Object.getPrototypeOf(function* () {}),
        Object.getPrototypeOf(async function* () {}),
    ];
}

export interface LockdownOptions {
    /** 封鎖後の `self.postMessage`（mod が直接呼んだときの警告など）。 */
    postMessageStub: (...args: unknown[]) => void;
    functionPrototypes: FunctionPrototypes;
    /** mod が OffscreenCanvas の大きさを書き換えても、ここまでに抑える。 */
    canvasLimits: CanvasLimits;
}

function prototypeChain(target: object): object[] {
    const proto = Object.getPrototypeOf(target) as object | null;
    return proto === null ? [target] : [target, ...prototypeChain(proto)];
}

function hasOwn(target: object, key: string): boolean {
    return Object.hasOwn(target, key);
}

function freezeProperty(target: object, key: string, value: unknown): void {
    Object.defineProperty(target, key, { value, writable: false, enumerable: false, configurable: false });
}

/** 呼ぶと必ず EvalError を投げる関数。`prototype` を元の値にして `instanceof` を壊さない。 */
function codegenStub(name: string, prototype: object | undefined): (...args: unknown[]) => never {
    const stub = function forbiddenCodegen(): never {
        throw new EvalError(CODEGEN_FORBIDDEN_MESSAGE);
    };
    Object.defineProperty(stub, 'name', { value: name });
    if (prototype) Object.defineProperty(stub, 'prototype', { value: prototype, writable: false });
    return stub;
}

function guardTimer(scope: object, original: (...args: unknown[]) => unknown) {
    return (handler: unknown, ...rest: unknown[]): unknown => {
        if (typeof handler !== 'function') throw new EvalError(CODEGEN_FORBIDDEN_MESSAGE);
        return original.call(scope, handler, ...rest);
    };
}

type Method = (this: unknown, ...args: unknown[]) => unknown;

/** WebGL の引数の GLenum と同じ変換（WebIDL の unsigned long）。`0x9246 + 2 ** 32` のような値で抜けさせない。 */
const toGlEnum = (value: unknown): number => Number(value) >>> 0;

function guardWebGlMethod(key: (typeof WEBGL_GUARDED_METHODS)[number], original: Method): Method {
    const guarded: Method =
        key === 'getExtension'
            ? function getExtension(this: unknown, name: unknown) {
                  // 元の関数も文字列に直すので、toString を持つオブジェクトで判定をすり抜けさせない
                  const text = String(name);
                  return concealedExtensions.has(text.toLowerCase()) ? null : original.call(this, text);
              }
            : key === 'getSupportedExtensions'
              ? function getSupportedExtensions(this: unknown) {
                    const list = original.call(this);
                    return Array.isArray(list)
                        ? list.filter((name) => !concealedExtensions.has(String(name).toLowerCase()))
                        : list;
                }
              : function getParameter(this: unknown, pname: unknown) {
                    const value = toGlEnum(pname);
                    if (UNMASKED_PARAMETERS.has(value)) return null;
                    const generic = GENERIC_PARAMETERS.get(value);
                    return generic !== undefined ? generic : original.call(this, value);
                };
    gpuGuards.add(guarded);
    return guarded;
}

/** WebGL のコンテキストのプロトタイプ（Worker に WebGL が無ければ空）。 */
function webGlPrototypes(scope: object): object[] {
    return WEBGL_CONTEXTS.flatMap((name) => {
        const ctor = (scope as Record<string, unknown>)[name];
        const prototype = typeof ctor === 'function' ? (ctor as { prototype?: unknown }).prototype : undefined;
        return typeof prototype === 'object' && prototype !== null ? [prototype] : [];
    });
}

/**
 * WebGL1・WebGL2 のチェーンで `key` を自前で持つ段。古い WebKit のように共通の親（WebGLRenderingContextBase）に
 * メソッドを持つ realm でも、同じ段を 2 回差し替えない（凍結した段の再定義は TypeError になり、封鎖ごと落ちる）。
 */
function webGlLevels(scope: object, key: string): object[] {
    return [...new Set(webGlPrototypes(scope).flatMap((prototype) => prototypeChain(prototype)))].filter((level) =>
        hasOwn(level, key),
    );
}

function offscreenCanvasPrototype(scope: object): object | null {
    const ctor = (scope as Record<string, unknown>).OffscreenCanvas;
    const prototype = typeof ctor === 'function' ? (ctor as { prototype?: unknown }).prototype : undefined;
    return typeof prototype === 'object' && prototype !== null ? prototype : null;
}

/** 元の getter（もう一方の辺を読むのに使う）。 */
function originalGetter(prototype: object, key: string): ((this: unknown) => unknown) | undefined {
    const level = prototypeChain(prototype).find((l) => hasOwn(l, key));
    return level
        ? (Object.getOwnPropertyDescriptor(level, key)?.get as ((this: unknown) => unknown) | undefined)
        : undefined;
}

/**
 * OffscreenCanvas の width / height の setter を、1 辺と画素数の上限に抑える。描く面の canvas はページに合成されるので、
 * mod が `canvas.width = 16384` と書くと巨大な描画バッファができてタブが落ちうる。上限は Host が面に決める値と同じ。
 * 縮めるのはいつでもでき、伸ばすときだけ「もう一方の辺 × この辺」が画素数の上限に収まるよう切り詰める。
 */
function guardCanvasSize(scope: object, limits: CanvasLimits): void {
    const prototype = offscreenCanvasPrototype(scope);
    if (!prototype) return;
    for (const key of CANVAS_SIZE_KEYS) {
        const otherGet = originalGetter(prototype, key === 'width' ? 'height' : 'width');
        for (const level of prototypeChain(prototype).filter((l) => hasOwn(l, key))) {
            const descriptor = Object.getOwnPropertyDescriptor(level, key);
            const set = descriptor?.set as ((this: unknown, value: unknown) => void) | undefined;
            if (!descriptor || !set || canvasGuards.has(set)) continue;
            const guarded = function setCanvasSize(this: unknown, value: unknown): void {
                const requested = Number(value);
                // 数でない・負の値は元の setter に任せる（EnforceRange で TypeError になる）
                if (!Number.isFinite(requested) || requested < 0) {
                    set.call(this, requested);
                    return;
                }
                const other = Number(otherGet?.call(this)) || 1;
                const max = Math.max(1, Math.min(limits.maxDimension, Math.floor(limits.maxPixels / other)));
                set.call(this, Math.min(requested, max));
            };
            canvasGuards.add(guarded);
            Object.defineProperty(level, key, {
                get: descriptor.get,
                set: guarded,
                enumerable: descriptor.enumerable,
                configurable: false,
            });
        }
    }
}

/** チェーン上で `key` を自前で持つ段すべてに `valueFor(level)` を定義する。 */
function replaceAlongChain(scope: object, key: string, valueFor: (level: object) => unknown): void {
    for (const level of prototypeChain(scope)) {
        if (hasOwn(level, key)) freezeProperty(level, key, valueFor(level));
    }
}

/**
 * `scope`（Worker の `self`）を封鎖する。呼び出し前に必要な参照（postMessage 等）は退避しておくこと。
 * 失敗した項目は {@link findLockdownLeaks} で検出できる。
 */
export function lockdownGlobalScope(scope: object, options: LockdownOptions): void {
    for (const key of BLOCKED_GLOBALS) {
        replaceAlongChain(scope, key, () => undefined);
    }

    replaceAlongChain(Object.getPrototypeOf(scope) as object, 'postMessage', () => undefined);
    freezeProperty(scope, 'postMessage', options.postMessageStub);

    for (const key of TIMER_GLOBALS) {
        const original = (scope as Record<string, unknown>)[key];
        if (typeof original !== 'function') continue;
        const guarded = guardTimer(scope, original as (...args: unknown[]) => unknown);
        replaceAlongChain(scope, key, () => guarded);
    }

    for (const key of WEBGL_GUARDED_METHODS) {
        for (const level of webGlLevels(scope, key)) {
            const original = Object.getOwnPropertyDescriptor(level, key)?.value;
            if (gpuGuards.has(original)) continue;
            freezeProperty(
                level,
                key,
                typeof original === 'function' ? guardWebGlMethod(key, original as Method) : undefined,
            );
        }
    }
    guardCanvasSize(scope, options.canvasLimits);

    const [functionPrototype] = options.functionPrototypes;
    replaceAlongChain(scope, 'eval', () => codegenStub('eval', undefined));
    replaceAlongChain(scope, 'Function', () => codegenStub('Function', functionPrototype));
    for (const prototype of options.functionPrototypes) {
        freezeProperty(prototype, 'constructor', codegenStub('Function', prototype));
    }
}

/**
 * 封鎖が効いていない入口を返す（空なら封鎖済み）。
 * getter は `this` 次第で例外を投げるため、値ではなくディスクリプタで判定する。
 */
export function findLockdownLeaks(scope: object, functionPrototypes: FunctionPrototypes): string[] {
    const chain = prototypeChain(scope);
    const leakedGlobals = BLOCKED_GLOBALS.filter((key) =>
        chain.some((level) => {
            const descriptor = Object.getOwnPropertyDescriptor(level, key);
            return descriptor !== undefined && (descriptor.get !== undefined || descriptor.value !== undefined);
        }),
    );
    const leakedConstructors = functionPrototypes
        .map((prototype, index) => ({ index, ctor: (prototype as { constructor?: unknown }).constructor }))
        .filter(({ ctor }) => !isCodegenStub(ctor))
        .map(({ index }) => `constructor#${index}`);
    const leakedCodegen = (['eval', 'Function'] as const).filter((key) =>
        chain.some((level) => hasOwn(level, key) && !isCodegenStub(Object.getOwnPropertyDescriptor(level, key)?.value)),
    );
    const leakedGpu = WEBGL_GUARDED_METHODS.filter((key) =>
        webGlLevels(scope, key).some((level) => !gpuGuards.has(Object.getOwnPropertyDescriptor(level, key)?.value)),
    ).map((key) => `webgl:${key}`);
    const canvasPrototype = offscreenCanvasPrototype(scope);
    const leakedCanvas = canvasPrototype
        ? CANVAS_SIZE_KEYS.filter((key) =>
              prototypeChain(canvasPrototype).some(
                  (level) =>
                      hasOwn(level, key) && !canvasGuards.has(Object.getOwnPropertyDescriptor(level, key)?.set ?? {}),
              ),
          ).map((key) => `canvas:${key}`)
        : [];
    return [...leakedGlobals, ...leakedConstructors, ...leakedCodegen, ...leakedGpu, ...leakedCanvas];
}

function isCodegenStub(fn: unknown): boolean {
    if (typeof fn !== 'function') return false;
    try {
        (fn as () => unknown)();
        return false;
    } catch (error) {
        return error instanceof EvalError && error.message === CODEGEN_FORBIDDEN_MESSAGE;
    }
}
