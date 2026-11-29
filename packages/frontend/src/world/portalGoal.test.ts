import type { LivelyInstance } from '@ubichill/shared';
import { describe, expect, it } from 'vitest';
import { planPortal } from './portalGoal';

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
