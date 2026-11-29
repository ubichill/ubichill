import type { PortalTarget } from '@ubichill/core-components';
import { firstElsewhere, type LivelyInstance } from '@ubichill/shared';
import type { PortalGoal } from './portalNavigation';

/** フィードを行き先にしたポータルが読む件数（今いるインスタンスを除いても先頭が残るよう、少し多めに） */
export const PORTAL_FEED_LIMIT = 5;

/** ポータルの行き先の決め方。via はフィードから選んだインスタンス（固定のワールドへ行くときは null） */
export type PortalPlan =
    | { goal: Extract<PortalGoal, { kind: 'instance' }>; via: LivelyInstance }
    | { goal: PortalTarget; via: null };

/**
 * ポータルの行き先を決める。フィードがあれば、その先頭（今いるインスタンスは除く）。無い・空・読めないときは
 * 固定のワールド（target）。どちらも無ければ null（押せない）。
 */
export function planPortal(
    portal: { target: PortalTarget | null; feed: string | null },
    lively: readonly LivelyInstance[] | null,
    here: string | null,
): PortalPlan | null {
    const via = portal.feed ? firstElsewhere(lively ?? [], here) : null;
    if (via) return { goal: { kind: 'instance', id: via.id }, via };
    return portal.target ? { goal: portal.target, via: null } : null;
}
