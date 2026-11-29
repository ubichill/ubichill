/**
 * openModSurface の失敗の code。SDK は UNSUPPORTED_FEATURE を「何度でも同じ」として覚え、それ以外は頼み直すので、
 * 今だけの失敗に UNSUPPORTED_FEATURE を返すと二度と開けなくなる。
 */
import { UbiErrorCode } from '@ubichill/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MotionPreference } from './surfaceActivity';
import { openModSurface } from './surfaceController';

const motion: MotionPreference = { isReduced: () => false, subscribe: () => () => {}, connect: () => () => {} };

function context(aborted = false) {
    const controller = new AbortController();
    if (aborted) controller.abort();
    return { signal: controller.signal, sendState: vi.fn() };
}

/** transferControlToOffscreen のあるブラウザのふり（DOM は無いので、置く前に失敗する分だけ確かめる）。 */
function stubTransferableCanvas() {
    class FakeCanvasElement {}
    Object.defineProperty(FakeCanvasElement.prototype, 'transferControlToOffscreen', { value: () => ({}) });
    vi.stubGlobal('HTMLCanvasElement', FakeCanvasElement);
}

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('openModSurface の失敗', () => {
    it('OffscreenCanvas に移せないブラウザは UNSUPPORTED_FEATURE（何度頼んでも同じ）', () => {
        vi.stubGlobal('HTMLCanvasElement', undefined);
        expect(() => openModSurface(null, context(), motion)).toThrow(
            expect.objectContaining({ code: UbiErrorCode.UNSUPPORTED_FEATURE }),
        );
    });

    it('置く場所がまだ無いのは RPC_HANDLER_ERROR（SDK が頼み直せる）', () => {
        stubTransferableCanvas();
        expect(() => openModSurface(null, context(), motion)).toThrow(
            expect.objectContaining({ code: UbiErrorCode.RPC_HANDLER_ERROR }),
        );
    });

    it('止まった mod には置かない', () => {
        stubTransferableCanvas();
        const container = {} as HTMLElement;
        expect(() => openModSurface(container, context(true), motion)).toThrow(
            expect.objectContaining({ code: UbiErrorCode.UNSUPPORTED_FEATURE }),
        );
    });
});
