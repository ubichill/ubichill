import { effectiveFeedLimit, isFeedName } from '@ubichill/core-components';
import { useWorld } from '@ubichill/react';
import { type FeedItem, feedReadCount, pickFeedItem } from '@ubichill/shared';
import { useMemo } from 'react';
import { type EntityScript, portalConfirmName } from './entityButton';
import { feedSourceOf } from './feedBinding';
import { useCurrentInstanceId, useFeedReader } from './feedContext';
import { choosePortalVia, feedPortalConfirmName, PORTAL_FEED_TIMEOUT_MS, planPortal, settleWithin } from './portalGoal';
import { usePortalLookup, usePortalNavigation } from './portalNavigation';
import { scrollWorldTo } from './scrollWorld';
import { entityCenter } from './worldPlaces';
import { useWorldRemix } from './worldRemix';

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
    const remix = useWorldRemix();
    return useMemo(() => {
        const warpPoint = (target: string) => (target ? entityCenter(entities.values(), target) : null);
        /** shown は押したボタンが見せていた件（フィードを指した UI・ポータル）。ポータルはそこへ移る */
        const ready = (script: EntityScript, shown: FeedItem | null = null): boolean => {
            if (script.kind === 'warp') return warpPoint(script.target) !== null;
            if (script.kind === 'switch') return script.ready;
            if (script.kind === 'remix') return !!remix;
            // フィードの行き先は押したときに読み直す（空でも固定のワールドがあれば移れる）
            return !!go && (!!script.target || !!shown || (!!script.source && !!reader));
        };
        const run = async (script: EntityScript, pressedName: string, shown: FeedItem | null = null): Promise<void> => {
            if (!ready(script, shown)) return;
            if (script.kind === 'warp') {
                const point = warpPoint(script.target);
                if (point) scrollWorldTo(point, environment.worldSize);
            } else if (script.kind === 'switch') {
                pressSwitch(script.id);
            } else if (script.kind === 'remix') {
                await remix?.();
            } else if (go) {
                // 見せていた件がまだあればそこへ、無くなっていれば押したときのにぎわいで選び直す
                const config = script.source ? feedSourceOf(entities.values(), script.source) : null;
                const source = config && isFeedName(config.feed) ? { ...config, feed: config.feed } : null;
                const limit = source ? effectiveFeedLimit(source.limit) : 0;
                const fresh =
                    source && reader
                        ? await settleWithin(
                              reader(source.feed, feedReadCount(limit, source.excludeHere)),
                              PORTAL_FEED_TIMEOUT_MS,
                          )
                        : null;
                const picked =
                    source && fresh
                        ? pickFeedItem(fresh, { here, excludeHere: source.excludeHere, item: script.item, limit })
                        : null;
                const plan = planPortal(script, choosePortalVia(shown, fresh, picked));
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
    }, [entities, environment.worldSize, pressSwitch, go, lookup, reader, here, remix]);
}
