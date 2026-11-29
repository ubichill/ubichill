import { describe, expect, it, vi } from 'vitest';
import { createMotionStore, type MotionSetting, resolveReducedMotion } from './motionSetting';

function fakeMedia(initial: boolean) {
    const handlers = new Set<() => void>();
    return {
        matches: initial,
        addEventListener: vi.fn((_: string, handler: () => void) => handlers.add(handler)),
        removeEventListener: vi.fn((_: string, handler: () => void) => handlers.delete(handler)),
        flip(next: boolean) {
            this.matches = next;
            for (const handler of handlers) handler();
        },
        get listening() {
            return handlers.size;
        },
    };
}

function storeWith(saved: MotionSetting, systemReduce: boolean) {
    const media = fakeMedia(systemReduce);
    const written: MotionSetting[] = [];
    const store = createMotionStore({
        read: () => saved,
        write: (setting) => written.push(setting),
        media: media as unknown as MediaQueryList,
    });
    return { store, media, written };
}

describe('resolveReducedMotion', () => {
    it('system は OS の希望に従い、reduce・full は OS を無視する', () => {
        expect(resolveReducedMotion('system', true)).toBe(true);
        expect(resolveReducedMotion('system', false)).toBe(false);
        expect(resolveReducedMotion('reduce', false)).toBe(true);
        expect(resolveReducedMotion('full', true)).toBe(false);
    });
});

describe('createMotionStore', () => {
    it('OS の希望が変わると system のときだけ知らせる', () => {
        const { store, media } = storeWith('system', false);
        const listener = vi.fn();
        store.subscribe(listener);
        media.flip(true);
        expect(store.get().reduced).toBe(true);
        expect(listener).toHaveBeenCalledTimes(1);

        store.set('full');
        listener.mockClear();
        media.flip(false);
        media.flip(true);
        expect(store.get().reduced).toBe(false);
        expect(listener).not.toHaveBeenCalled();
    });

    it('同じ値に変えても知らせない（描き直しを起こさない）', () => {
        const { store } = storeWith('reduce', false);
        const listener = vi.fn();
        store.subscribe(listener);
        store.set('reduce');
        expect(listener).not.toHaveBeenCalled();
    });

    it('設定は保存し、値が同じでも結果が変われば知らせる', () => {
        const { store, written } = storeWith('system', true);
        const listener = vi.fn();
        store.subscribe(listener);
        // system（OS が止める）→ reduce: 止めるのは同じだが設定の表示が変わる
        store.set('reduce');
        expect(written).toEqual(['reduce']);
        expect(listener).toHaveBeenCalledTimes(1);
        expect(store.get()).toEqual({ setting: 'reduce', reduced: true });
    });

    it('最後の購読をやめると OS の変化の購読も外す', () => {
        const { store, media } = storeWith('system', false);
        const stopA = store.subscribe(vi.fn());
        const stopB = store.subscribe(vi.fn());
        expect(media.listening).toBe(1);
        stopA();
        expect(media.listening).toBe(1);
        stopB();
        expect(media.listening).toBe(0);
    });

    it('購読が無い間に OS の希望が変わっても、読むときと次の購読で今の値になる（古い値を使わない）', () => {
        const { store, media } = storeWith('system', false);
        expect(store.get().reduced).toBe(false);
        // 購読していない間は change が届かない（fakeMedia は handler が無いので知らせない）
        media.flip(true);
        expect(store.get().reduced).toBe(true);
        media.flip(false);
        const listener = vi.fn();
        store.subscribe(listener);
        expect(store.get().reduced).toBe(false);
        expect(listener).not.toHaveBeenCalled();
    });

    it('購読が無い間に読んでも、値が同じなら同じものを返す（useSyncExternalStore が描き直しを繰り返さない）', () => {
        const { store } = storeWith('system', true);
        expect(store.get()).toBe(store.get());
    });

    it('matchMedia が無い環境では OS の希望を「止めない」とみなす', () => {
        const store = createMotionStore({ read: () => 'system', write: vi.fn(), media: null });
        expect(store.get().reduced).toBe(false);
        expect(() => store.subscribe(vi.fn())()).not.toThrow();
    });
});
