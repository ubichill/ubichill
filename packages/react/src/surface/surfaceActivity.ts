/**
 * 描く面を動かすか止めるかの判断。Host の中でここだけが決める（mod ごとに止め方が違うと、止まらないものが残る）。
 *
 * 「動きを減らす」は {@link motionPreference} が持つ。既定は OS の `prefers-reduced-motion` で、
 * 利用者の設定ができたら `motionPreference.connect(...)` で出どころを差し替える。
 */
import type { SurfaceActivity } from '@ubichill/shared';

export interface SurfaceConditions {
    /** タブが表に出ている（`document.visibilityState === 'visible'`）。 */
    pageVisible: boolean;
    /** 面が画面に出ていて、大きさがある。 */
    onScreen: boolean;
    /** 動きを減らす。 */
    reducedMotion: boolean;
}

/** 見えていなければ描かない。動きを減らすなら止まった 1 枚だけ描く。それ以外は毎フレーム描く。 */
export function decideSurfaceActivity(conditions: SurfaceConditions): SurfaceActivity {
    if (!conditions.pageVisible || !conditions.onScreen) return 'paused';
    return conditions.reducedMotion ? 'still' : 'running';
}

/** 「動きを減らす」の出どころ。frontend の設定（`isMotionReduced`・`subscribeMotion`）をそのまま渡せる形。 */
export interface MotionSource {
    isReduced(): boolean;
    /** 変わったら呼ぶ。返り値で外す。 */
    subscribe(listener: () => void): () => void;
}

export interface MotionPreference {
    /** 今、動きを減らすか。 */
    isReduced(): boolean;
    subscribe(listener: () => void): () => void;
    /** 出どころを差し替える（利用者の設定など）。返り値を呼ぶと既定（OS）に戻す。 */
    connect(source: MotionSource): () => void;
}

export function createMotionPreference(fallback: MotionSource): MotionPreference {
    const listeners = new Set<() => void>();
    const current: { source: MotionSource; unsubscribe: (() => void) | null } = { source: fallback, unsubscribe: null };
    const notify = (): void => {
        for (const listener of [...listeners]) listener();
    };
    const attach = (source: MotionSource): void => {
        current.unsubscribe?.();
        current.source = source;
        current.unsubscribe = listeners.size > 0 ? source.subscribe(notify) : null;
    };
    return {
        isReduced: () => current.source.isReduced(),
        subscribe(listener) {
            listeners.add(listener);
            if (!current.unsubscribe) current.unsubscribe = current.source.subscribe(notify);
            return () => {
                listeners.delete(listener);
                if (listeners.size === 0) {
                    current.unsubscribe?.();
                    current.unsubscribe = null;
                }
            };
        },
        connect(source) {
            const before = current.source.isReduced();
            attach(source);
            if (source.isReduced() !== before) notify();
            return () => {
                if (current.source !== source) return;
                const was = source.isReduced();
                attach(fallback);
                if (fallback.isReduced() !== was) notify();
            };
        },
    };
}

/** OS の `prefers-reduced-motion`。matchMedia の無い環境（テスト・古いブラウザ）では減らさない。 */
export function systemMotionSource(): MotionSource {
    const query = (): MediaQueryList | null =>
        typeof window !== 'undefined' && typeof window.matchMedia === 'function'
            ? window.matchMedia('(prefers-reduced-motion: reduce)')
            : null;
    return {
        isReduced: () => query()?.matches ?? false,
        subscribe(listener) {
            const list = query();
            list?.addEventListener('change', listener);
            return () => list?.removeEventListener('change', listener);
        },
    };
}

/** Host 全体で 1 つ（描く面はすべてこれに従う）。 */
export const motionPreference = createMotionPreference(systemMotionSource());
