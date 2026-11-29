/**
 * 「動きを減らす」。ワールドの動き（置いた絵の動き・背景の動画・視差・mod の描く面）を 1 か所で止める。
 * 既定は OS の `prefers-reduced-motion` に従い、設定で上書きできる（端末ごと。localStorage）。
 */
import { motionPreference } from '@ubichill/react';
import { useSyncExternalStore } from 'react';
import { SETTINGS_KEYS } from './keys';
import { readSetting, writeSetting } from './store';

export const MOTION_SETTINGS = ['system', 'reduce', 'full'] as const;
export type MotionSetting = (typeof MOTION_SETTINGS)[number];

const isMotionSetting = (value: unknown): value is MotionSetting =>
    typeof value === 'string' && (MOTION_SETTINGS as readonly string[]).includes(value);

/** 設定と OS の希望から、動きを止めるか。 */
export function resolveReducedMotion(setting: MotionSetting, systemPrefersReduce: boolean): boolean {
    return setting === 'system' ? systemPrefersReduce : setting === 'reduce';
}

const QUERY = '(prefers-reduced-motion: reduce)';

interface MotionState {
    setting: MotionSetting;
    reduced: boolean;
}

/** 購読と今の値。テストでは matchMedia と保存先を差し替える。 */
export function createMotionStore(env: {
    read(): MotionSetting;
    write(setting: MotionSetting): void;
    media: Pick<MediaQueryList, 'matches' | 'addEventListener' | 'removeEventListener'> | null;
}) {
    const listeners = new Set<() => void>();
    const compute = (setting: MotionSetting): MotionState => ({
        setting,
        reduced: resolveReducedMotion(setting, env.media?.matches ?? false),
    });
    const state = { current: compute(env.read()) };
    const publish = (next: MotionState) => {
        if (next.setting === state.current.setting && next.reduced === state.current.reduced) return;
        state.current = next;
        for (const listener of listeners) listener();
    };
    const onSystemChange = () => publish(compute(state.current.setting));
    /** 購読が無い間は OS の変化を聞いていないので、読むときに今の値へ合わせる（同じ値なら同じものを返す） */
    const refresh = () => {
        const next = compute(state.current.setting);
        if (next.reduced !== state.current.reduced) state.current = next;
    };

    return {
        get: (): MotionState => {
            if (listeners.size === 0) refresh();
            return state.current;
        },
        set(setting: MotionSetting) {
            env.write(setting);
            publish(compute(setting));
        },
        subscribe(listener: () => void): () => void {
            if (listeners.size === 0) {
                refresh();
                env.media?.addEventListener('change', onSystemChange);
            }
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
                if (listeners.size === 0) env.media?.removeEventListener('change', onSystemChange);
            };
        },
    };
}

const motionStore = createMotionStore({
    read: () => readSetting(SETTINGS_KEYS.motion, 'system', isMotionSetting),
    write: (setting) => writeSetting(SETTINGS_KEYS.motion, setting),
    media: typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(QUERY) : null,
});

/** 今、動きを止めるか（描画の外から読む。mod の描く面など）。 */
export const isMotionReduced = (): boolean => motionStore.get().reduced;

/** 止める・動かすが変わったら呼ぶ。戻り値で購読をやめる。 */
export const subscribeMotion = (listener: () => void): (() => void) => motionStore.subscribe(listener);

/** mod の描く面（`@ubichill/react`）も、この設定で止める。起動時に 1 回呼ぶ。 */
export const connectMotionToSurfaces = (): (() => void) =>
    motionPreference.connect({ isReduced: isMotionReduced, subscribe: subscribeMotion });

/** 動きを止めるか。設定か OS の希望が変われば描き直す。 */
export function useReducedMotion(): boolean {
    return useSyncExternalStore(motionStore.subscribe, () => motionStore.get().reduced);
}

/** 設定の画面で使う。 */
export function useMotionSetting(): readonly [MotionSetting, (setting: MotionSetting) => void] {
    const setting = useSyncExternalStore(motionStore.subscribe, () => motionStore.get().setting);
    return [setting, motionStore.set] as const;
}
