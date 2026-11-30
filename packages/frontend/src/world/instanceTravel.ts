import type { TravelToInstance } from '@ubichill/react';
import { UbiError, UbiErrorCode } from '@ubichill/shared';
import { hasOpenDialog } from '../components/ui/dialogLayer';
import type { PortalLookup, PortalNavigate } from './portalNavigation';

/** 行き先の名前を引けず、mod も名前を書かなかったときに確かめる画面に出す名前 */
export const INSTANCE_TRAVEL_FALLBACK_LABEL = 'ほかのインスタンス';

/**
 * mod の `Ubi.portal.open` を、この画面の移り方（確かめる画面を含む）につなぐ。行き先はこのサーバーの部屋。
 * 確かめる画面と読み込み画面には、本体が引いた行き先のワールドの名前を、mod の書いた名前より先に出す（mod に名前を偽らせない）。
 * 引けなければ mod の名前、それも無ければ決まった名前にする。
 */
export function createInstanceTravel(
    navigate: PortalNavigate,
    lookup: PortalLookup | null,
    /** 確かめる画面などのダイアログが出ているか。出ていれば mod の頼みでは移らない（利用者の確認の文を差し替えさせない） */
    dialogOpen: () => boolean = hasOpenDialog,
): TravelToInstance {
    return async (instanceId, label) => {
        const goal = { kind: 'instance', id: instanceId } as const;
        const destination = lookup ? await lookup(goal).catch(() => null) : null;
        const name = destination?.name;
        const look = name
            ? { displayName: name, ...(destination?.thumbnail ? { thumbnail: destination.thumbnail } : {}) }
            : undefined;
        // 行き先を引いている間に開いたダイアログも見る（確かめる画面はこの直後に出る）
        if (dialogOpen()) {
            throw new UbiError(UbiErrorCode.PORTAL_BUSY, 'ほかの確認が出ている間は、ほかのインスタンスへ移れません');
        }
        return navigate(goal, name ?? label ?? INSTANCE_TRAVEL_FALLBACK_LABEL, look);
    };
}
