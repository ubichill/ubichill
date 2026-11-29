import type { LivelyInstance } from '@ubichill/shared';
import { describe, expect, it } from 'vitest';
import { FEED_SAMPLES, feedBindingOf, feedSourceOf } from './feedBinding';

const lively = (id: string): LivelyInstance => ({
    id,
    worldId: `w-${id}`,
    worldName: `W ${id}`,
    people: 3,
    capacity: 10,
});
const config = { feed: 'instances.lively', limit: 5, excludeHere: true } as const;

describe('feedSourceOf', () => {
    const parts = [
        { id: 'a::0', entityId: 'a', type: 'core:text', data: {} },
        { id: 'lively::0', entityId: 'lively', type: 'core:feed', data: { limit: 3 } },
        { id: 'broken::0', entityId: 'broken', type: 'core:feed', data: { feed: 'instances.secret' } },
    ];

    it('指した Entity のフィードの部品の設定（既定を補う）', () => {
        expect(feedSourceOf(parts, 'lively')).toEqual({ feed: 'instances.lively', limit: 3, excludeHere: true });
    });

    it('フィードの部品が無い・読めない Entity は null', () => {
        expect(feedSourceOf(parts, 'a')).toBeNull();
        expect(feedSourceOf(parts, 'broken')).toBeNull();
        expect(feedSourceOf(parts, 'nothing')).toBeNull();
    });
});

describe('feedBindingOf', () => {
    const room = { here: 'here', editing: false };

    it('フィードを指していなければ none', () => {
        expect(feedBindingOf({ source: '', item: 1 }, config, [lively('a')], room)).toEqual({ kind: 'none' });
    });

    it('今いる所を除いて item 件目', () => {
        const items = [lively('here'), lively('a'), lively('b')];
        expect(feedBindingOf({ source: 'f', item: 2 }, config, items, room)).toEqual({
            kind: 'item',
            feed: 'instances.lively',
            item: lively('b'),
            sample: false,
        });
    });

    it('部屋では、件が無い・まだ読めていない・指した部品が無いと描かない', () => {
        expect(feedBindingOf({ source: 'f', item: 3 }, config, [lively('a')], room)).toEqual({ kind: 'missing' });
        expect(feedBindingOf({ source: 'f', item: 1 }, config, null, room)).toEqual({ kind: 'missing' });
        expect(feedBindingOf({ source: 'f', item: 1 }, null, [lively('a')], room)).toEqual({ kind: 'missing' });
    });

    it('エディタでは、件が無ければ見本を出す（指した部品が無いときは出さない）', () => {
        const editor = { here: null, editing: true };
        expect(feedBindingOf({ source: 'f', item: 4 }, config, [], editor)).toEqual({
            kind: 'item',
            feed: 'instances.lively',
            item: FEED_SAMPLES['instances.lively'],
            sample: true,
        });
        expect(feedBindingOf({ source: 'f', item: 1 }, null, [], editor)).toEqual({ kind: 'missing' });
    });
});
