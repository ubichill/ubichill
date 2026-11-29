import { describe, expect, it } from 'vitest';
import { WorldDefinitionSchema } from '../schemas/world.schema';
import { findFeedProblems } from './feedProblems';

const entities = (list: unknown[]) =>
    WorldDefinitionSchema.parse({
        apiVersion: 'ubichill.com/v1alpha1',
        kind: 'World',
        metadata: { name: 'w', version: '1.0.0' },
        spec: { displayName: 'W', initialEntities: list },
    }).spec.initialEntities;

const feed = (id: string, data: Record<string, unknown>) => ({
    id,
    transform: { x: 0, y: 0 },
    components: [{ type: 'core:feed', data }],
});
const card = (id: string, item: number, children: unknown[] = []) => ({
    id,
    transform: { x: 0, y: 0 },
    components: [{ type: 'core:ui', data: { text: '{worldName}', source: 'lively', item } }],
    children,
});

describe('findFeedProblems', () => {
    it('読む件数の中を指していれば問題なし', () => {
        expect(findFeedProblems(entities([feed('lively', { limit: 3 }), card('a', 3)]))).toEqual([]);
    });

    it('読む件数を超える件を指した部品（子も）を知らせる', () => {
        const problems = findFeedProblems(entities([feed('lively', { limit: 3 }), card('a', 1, [card('b', 4)])]));
        expect(problems).toEqual([
            { entityId: 'b', message: '4 件目は、フィード（lively）の読む件数（3）を超えるので出ません' },
        ]);
    });

    it('知らないフィード・上限を超える件数をフィードの部品に知らせる', () => {
        const problems = findFeedProblems(entities([feed('lively', { feed: 'notes.public', limit: 50 })]));
        expect(problems.map((problem) => problem.entityId)).toEqual(['lively', 'lively']);
        expect(problems[0]?.message).toContain('notes.public');
        expect(problems[1]?.message).toContain('20 件まで');
    });

    it('上限を超える件数のフィードは、丸めた件数で比べる', () => {
        const problems = findFeedProblems(entities([feed('lively', { limit: 50 }), card('a', 21)]));
        expect(problems.find((problem) => problem.entityId === 'a')?.message).toContain('読む件数（20）');
    });
});
