import type { LivelyInstance } from '@ubichill/shared';
import { describe, expect, it } from 'vitest';
import { feedPortalConfirmName, planPortal, settleWithin } from './portalGoal';

const lively = (id: string): LivelyInstance => ({
    id,
    worldId: `w-${id}`,
    worldName: `W ${id}`,
    people: 3,
    capacity: 10,
});
const cafe = { kind: 'share', path: '@alice/cafe' } as const;

describe('planPortal', () => {
    it('フィードの先頭のインスタンスへ（今いる所は飛ばす）', () => {
        const plan = planPortal({ target: cafe, feed: 'instances.lively' }, [lively('here'), lively('there')], 'here');
        expect(plan).toEqual({ goal: { kind: 'instance', id: 'there' }, via: lively('there') });
    });

    it('フィードが空・読めない・今いる所しかないときは、固定のワールドへ', () => {
        for (const items of [[], null, [lively('here')]]) {
            expect(planPortal({ target: cafe, feed: 'instances.lively' }, items, 'here')).toEqual({
                goal: cafe,
                via: null,
            });
        }
    });

    it('どちらも無ければ押せない（null）', () => {
        expect(planPortal({ target: null, feed: 'instances.lively' }, [], null)).toBeNull();
        expect(planPortal({ target: null, feed: null }, [lively('a')], null)).toBeNull();
    });

    it('フィードを書いていないポータルは、フィードを読めても固定のワールドへ', () => {
        expect(planPortal({ target: cafe, feed: null }, [lively('a')], null)).toEqual({ goal: cafe, via: null });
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
