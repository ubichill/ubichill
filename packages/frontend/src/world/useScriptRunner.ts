import { useWorld } from '@ubichill/react';
import { useMemo } from 'react';
import { type EntityScript, portalConfirmName } from './entityButton';
import { useCurrentInstanceId, useFeedReader } from './feedContext';
import {
    feedPortalConfirmName,
    PORTAL_FEED_LIMIT,
    PORTAL_FEED_TIMEOUT_MS,
    planPortal,
    settleWithin,
} from './portalGoal';
import { usePortalLookup, usePortalNavigation } from './portalNavigation';
import { scrollWorldTo } from './scrollWorld';
import { entityCenter } from './worldPlaces';

/**
 * スクリプトを動かす。標準のボタン（スクリプトが自分で描く）と UI のボタンの両方がこれを使い、動き方を 1 か所にする。
 * 動かせない（行き先が無い・移り方が渡されていない）ものは ready が false。run は動き終わると解決する
 * （ポータルは移る流れが終わるまで）。pressedName は、ポータルの名前も行き先のワールドの名前も無いときに確かめる画面に出す。
 */
export function useScriptRunner() {
    const { entities, environment, pressSwitch } = useWorld();
    const go = usePortalNavigation();
    const lookup = usePortalLookup();
    const reader = useFeedReader();
    const here = useCurrentInstanceId();
    return useMemo(() => {
        const warpPoint = (target: string) => (target ? entityCenter(entities.values(), target) : null);
        const ready = (script: EntityScript): boolean => {
            if (script.kind === 'warp') return warpPoint(script.target) !== null;
            if (script.kind === 'switch') return script.ready;
            // フィードの行き先は押したときに読む（空でも固定のワールドがあれば移れる）
            return !!go && (!!script.target || (!!script.feed && !!reader));
        };
        const run = async (script: EntityScript, pressedName: string): Promise<void> => {
            if (!ready(script)) return;
            if (script.kind === 'warp') {
                const point = warpPoint(script.target);
                if (point) scrollWorldTo(point, environment.worldSize);
            } else if (script.kind === 'switch') {
                pressSwitch(script.id);
            } else if (go) {
                // 押したときのにぎわいで決める（出している行き先は数十秒前のものかもしれない）
                const lively =
                    script.feed && reader
                        ? await settleWithin(reader(script.feed, PORTAL_FEED_LIMIT), PORTAL_FEED_TIMEOUT_MS)
                        : null;
                const plan = planPortal(script, lively, here);
                if (!plan) return;
                if (plan.via) {
                    const look = { displayName: plan.via.worldName, thumbnail: plan.via.thumbnail };
                    await go(plan.goal, feedPortalConfirmName(script.label, plan.via.worldName), look);
                } else {
                    const target = plan.goal;
                    await go(target, await portalConfirmName({ label: script.label, target }, lookup, pressedName));
                }
            }
        };
        return { ready, run };
    }, [entities, environment.worldSize, pressSwitch, go, lookup, reader, here]);
}
