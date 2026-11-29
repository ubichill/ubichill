import type { PortalTarget } from '@ubichill/core-components';
import type { LivelyInstance } from '@ubichill/shared';
import type { PortalGoal } from './portalNavigation';

/** 押したときにフィードを読むのを待つ時間。応答が無ければ固定のワールドへ（押したまま固まらない） */
export const PORTAL_FEED_TIMEOUT_MS = 3_000;

/** 時間までに解決しなければ null（失敗も null） */
export function settleWithin<T>(pending: Promise<T>, ms: number): Promise<T | null> {
    return new Promise((resolve) => {
        const timer = setTimeout(() => resolve(null), ms);
        pending.then(
            (value) => {
                clearTimeout(timer);
                resolve(value);
            },
            () => {
                clearTimeout(timer);
                resolve(null);
            },
        );
    });
}

/** フィードの先へ移る前に確かめる画面に出す名前。作者の名前と、押した時点の行き先のワールドの名前の両方を出す */
export const feedPortalConfirmName = (label: string, worldName: string): string =>
    label ? `${label}（${worldName}）` : worldName;

/** ポータルの行き先の決め方。via はフィードから選んだインスタンス（固定のワールドへ行くときは null） */
export type PortalPlan =
    | { goal: Extract<PortalGoal, { kind: 'instance' }>; via: LivelyInstance }
    | { goal: PortalTarget; via: null };

/**
 * ポータルの行き先を決める。指したフィードの件（via）があればそのインスタンス、無ければ固定のワールド（target）。
 * どちらも無ければ null（押せない）。
 */
export function planPortal(portal: { target: PortalTarget | null }, via: LivelyInstance | null): PortalPlan | null {
    if (via) return { goal: { kind: 'instance', id: via.id }, via };
    return portal.target ? { goal: portal.target, via: null } : null;
}

/**
 * 押したときに移る件。見せていた件（shown）が読み直した一覧にまだあれば（読み直せなかったときも）そこへ移る
 * （押したのに確かめる画面に別の所が出ないように）。無くなっていれば、読み直した一覧で選び直した件（picked）。
 */
export function choosePortalVia(
    shown: LivelyInstance | null,
    fresh: readonly LivelyInstance[] | null,
    picked: LivelyInstance | null,
): LivelyInstance | null {
    if (shown && (!fresh || fresh.some((entry) => entry.id === shown.id))) return shown;
    return picked;
}
