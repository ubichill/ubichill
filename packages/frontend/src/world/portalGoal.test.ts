import type { LivelyInstance } from '@ubichill/shared';
import { describe, expect, it } from 'vitest';
import { choosePortalVia, feedPortalConfirmName, planPortal, settleWithin } from './portalGoal';

const lively = (id: string): LivelyInstance => ({
    id,
    worldId: `w-${id}`,
    worldName: `W ${id}`,
    people: 3,
    capacity: 10,
});
const cafe = { kind: 'share', path: '@alice/cafe' } as const;

describe('planPortal', () => {
    it('指したフィードの件があれば、そのインスタンスへ', () => {
        expect(planPortal({ target: cafe }, lively('there'))).toEqual({
            goal: { kind: 'instance', id: 'there' },
            via: lively('there'),
        });
    });

    it('件が無ければ固定のワールドへ、それも無ければ押せない（null）', () => {
        expect(planPortal({ target: cafe }, null)).toEqual({ goal: cafe, via: null });
        expect(planPortal({ target: null }, null)).toBeNull();
    });
});

describe('settleWithin', () => {
    it('時間までに解決すればその値、失敗・時間切れは null', async () => {
        await expect(settleWithin(Promise.resolve([1]), 50)).resolves.toEqual([1]);
        await expect(settleWithin(Promise.reject(new Error('x')), 50)).resolves.toBeNull();
        await expect(settleWithin(new Promise(() => {}), 10)).resolves.toBeNull();
    });
});

describe('feedPortalConfirmName', () => {
    it('作者の名前があれば、押した時点の行き先のワールドの名前を添える', () => {
        expect(feedPortalConfirmName('にぎわっている所へ', '夜のカフェ')).toBe('にぎわっている所へ（夜のカフェ）');
        expect(feedPortalConfirmName('', '夜のカフェ')).toBe('夜のカフェ');
    });
});

describe('choosePortalVia', () => {
    it('見せていた件が読み直した一覧にまだあれば、順位が入れ替わってもそこへ（押した所と違う所へ移さない）', () => {
        const shown = lively('b');
        expect(choosePortalVia(shown, [lively('c'), lively('b')], lively('c'))).toEqual(shown);
    });

    it('読み直せなかったときも、見せていた件へ（入れるかは移る前に確かめる）', () => {
        expect(choosePortalVia(lively('b'), null, null)).toEqual(lively('b'));
    });

    it('見せていた件が無くなっていれば、読み直した一覧で選び直した件', () => {
        expect(choosePortalVia(lively('b'), [lively('c')], lively('c'))).toEqual(lively('c'));
        expect(choosePortalVia(lively('b'), [], null)).toBeNull();
    });

    it('見せていた件が無ければ（UI のボタンでないポータルの読み込み前など）、選び直した件', () => {
        expect(choosePortalVia(null, [lively('a')], lively('a'))).toEqual(lively('a'));
        expect(choosePortalVia(null, null, null)).toBeNull();
    });
});
