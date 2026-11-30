import { describe, expect, it, vi } from 'vitest';
import { createInstanceTravel, INSTANCE_TRAVEL_FALLBACK_LABEL } from './instanceTravel';
import type { PortalDestination, PortalLookup, PortalNavigate } from './portalNavigation';

const navigateMock = () => vi.fn<PortalNavigate>(async () => false);
const lookupReturning = (destination: PortalDestination | null): PortalLookup => vi.fn(async () => destination);

describe('createInstanceTravel', () => {
    it('ほかの確認などのダイアログが出ていれば移らず PORTAL_BUSY（利用者の確認の文を差し替えさせない）', async () => {
        const navigate = navigateMock();
        const travel = createInstanceTravel(navigate, null, () => true);
        await expect(travel('room-1', '広場')).rejects.toMatchObject({ code: 'PORTAL_BUSY' });
        expect(navigate).not.toHaveBeenCalled();
    });

    it('行き先を引いている間に開いたダイアログも見る', async () => {
        const navigate = navigateMock();
        const dialog = { open: false };
        const lookup: PortalLookup = async () => {
            dialog.open = true;
            return { name: '夜の丘' };
        };
        await expect(createInstanceTravel(navigate, lookup, () => dialog.open)('room-1', null)).rejects.toMatchObject({
            code: 'PORTAL_BUSY',
        });
        expect(navigate).not.toHaveBeenCalled();
    });

    it('部屋へ移る流れに、本体が引いたワールドの名前とサムネイルを渡す（mod の書いた名前より先）', async () => {
        const navigate = navigateMock();
        const lookup = lookupReturning({ name: '夜の丘', thumbnail: 'https://x/t.webp' });
        await createInstanceTravel(navigate, lookup)('room-1', 'ホーム');
        expect(lookup).toHaveBeenCalledWith({ kind: 'instance', id: 'room-1' });
        expect(navigate).toHaveBeenCalledWith({ kind: 'instance', id: 'room-1' }, '夜の丘', {
            displayName: '夜の丘',
            thumbnail: 'https://x/t.webp',
        });
    });

    it('行き先の名前を引けなければ mod の名前、それも無ければ決まった名前（読み込み画面の見た目は渡さない）', async () => {
        const navigate = navigateMock();
        await createInstanceTravel(navigate, lookupReturning({ unknown: true }))('room-1', '広場');
        await createInstanceTravel(navigate, lookupReturning(null))('room-2', null);
        await createInstanceTravel(navigate, null)('room-3', null);
        expect(navigate.mock.calls).toEqual([
            [{ kind: 'instance', id: 'room-1' }, '広場', undefined],
            [{ kind: 'instance', id: 'room-2' }, INSTANCE_TRAVEL_FALLBACK_LABEL, undefined],
            [{ kind: 'instance', id: 'room-3' }, INSTANCE_TRAVEL_FALLBACK_LABEL, undefined],
        ]);
    });

    it('行き先を引くのに失敗しても移る流れは止めない（確かめる画面で本体が入れるかを確かめ直す）', async () => {
        const navigate = navigateMock();
        const lookup: PortalLookup = async () => {
            throw new Error('通信の失敗');
        };
        await createInstanceTravel(navigate, lookup)('room-1', '広場');
        expect(navigate).toHaveBeenCalledWith({ kind: 'instance', id: 'room-1' }, '広場', undefined);
    });

    it('移る流れが終わるまで解決しない', async () => {
        const answer = Promise.withResolvers<boolean>();
        const travel = createInstanceTravel(() => answer.promise, null)('room-1', null);
        const settled = vi.fn();
        void travel.then(settled);
        await Promise.resolve();
        expect(settled).not.toHaveBeenCalled();
        answer.resolve(true);
        await expect(travel).resolves.toBe(true);
        expect(settled).toHaveBeenCalled();
    });
});
