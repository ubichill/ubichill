import { describe, expect, it, vi } from 'vitest';
import { createMotionPreference, decideSurfaceActivity, type MotionSource } from './surfaceActivity';

describe('decideSurfaceActivity', () => {
    it.each([
        [{ pageVisible: true, onScreen: true, reducedMotion: false }, 'running'],
        [{ pageVisible: true, onScreen: true, reducedMotion: true }, 'still'],
        [{ pageVisible: false, onScreen: true, reducedMotion: false }, 'paused'],
        [{ pageVisible: true, onScreen: false, reducedMotion: false }, 'paused'],
        // 見えていないなら、動きを減らす設定でも 1 枚も描かない
        [{ pageVisible: false, onScreen: true, reducedMotion: true }, 'paused'],
        [{ pageVisible: true, onScreen: false, reducedMotion: true }, 'paused'],
    ] as const)('%o → %s', (conditions, expected) => {
        expect(decideSurfaceActivity(conditions)).toBe(expected);
    });
});

/** 手で切り替えられる出どころ。購読の数も数える（外し忘れを見る）。 */
function fakeSource(initial: boolean) {
    const listeners = new Set<() => void>();
    const value = { reduced: initial };
    const source: MotionSource = {
        isReduced: () => value.reduced,
        subscribe(listener) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
    };
    return {
        source,
        listeners,
        set(next: boolean) {
            value.reduced = next;
            for (const listener of [...listeners]) listener();
        },
    };
}

describe('createMotionPreference', () => {
    it('既定は OS（fallback）に従い、変わったら知らせる', () => {
        const os = fakeSource(false);
        const motion = createMotionPreference(os.source);
        const listener = vi.fn();
        motion.subscribe(listener);
        expect(motion.isReduced()).toBe(false);
        os.set(true);
        expect(motion.isReduced()).toBe(true);
        expect(listener).toHaveBeenCalledTimes(1);
    });

    it('利用者の設定をつなぐと OS を見なくなり、値が変わるときだけ知らせる', () => {
        const os = fakeSource(true);
        const setting = fakeSource(true);
        const motion = createMotionPreference(os.source);
        const listener = vi.fn();
        motion.subscribe(listener);

        motion.connect(setting.source);
        expect(listener).not.toHaveBeenCalled();
        expect(os.listeners.size).toBe(0);

        os.set(false);
        expect(motion.isReduced()).toBe(true);
        expect(listener).not.toHaveBeenCalled();

        setting.set(false);
        expect(motion.isReduced()).toBe(false);
        expect(listener).toHaveBeenCalledTimes(1);
    });

    it('外すと OS に戻り、値が変わるなら知らせる。古い外し方を後から呼んでも新しい出どころは外れない', () => {
        const os = fakeSource(false);
        const first = fakeSource(true);
        const second = fakeSource(true);
        const motion = createMotionPreference(os.source);
        const listener = vi.fn();
        motion.subscribe(listener);

        const disconnectFirst = motion.connect(first.source);
        expect(listener).toHaveBeenCalledTimes(1);
        motion.connect(second.source);
        disconnectFirst();
        expect(motion.isReduced()).toBe(true);
        expect(second.listeners.size).toBe(1);
    });

    it('購読者がいない間は出どころを購読しない', () => {
        const os = fakeSource(false);
        const motion = createMotionPreference(os.source);
        expect(os.listeners.size).toBe(0);
        const off = motion.subscribe(() => {});
        expect(os.listeners.size).toBe(1);
        off();
        expect(os.listeners.size).toBe(0);
    });
});
