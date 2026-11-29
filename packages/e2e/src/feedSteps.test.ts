import { describe, expect, it } from 'vitest';
import { livelyItemProblem } from './feedSteps';

const ok = { id: 'i1', worldId: 'w1', worldName: 'Cafe', people: 3, capacity: 10 };

describe('livelyItemProblem', () => {
    it('決まった形なら null（サムネイルは有っても無くてもよい）', () => {
        expect(livelyItemProblem(ok)).toBeNull();
        expect(livelyItemProblem({ ...ok, thumbnail: 'https://x/t.png' })).toBeNull();
    });

    it('欠けた項目・1 人・満員・決まっていない項目（個人の情報が混ざる）を見つける', () => {
        expect(livelyItemProblem({ ...ok, worldName: '' })).toContain('worldName');
        expect(livelyItemProblem({ ...ok, people: 1 })).toContain('2 人以上');
        expect(livelyItemProblem({ ...ok, capacity: 3 })).toContain('capacity');
        expect(livelyItemProblem({ ...ok, memberIds: ['u1'] })).toContain('memberIds');
        expect(livelyItemProblem('x')).toContain('オブジェクト');
    });
});
