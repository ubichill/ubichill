import type { LivelyInstance } from '@ubichill/shared';
import { describe, expect, it } from 'vitest';
import { FEED_SAMPLES, feedBindingOf, feedSourceOf, shownItem } from './feedBinding';

const lively = (id: string): LivelyInstance => ({
    id,
    worldId: `w-${id}`,
    worldName: `W ${id}`,
    people: 3,
    capacity: 10,
});
const config = { feed: 'instances.lively', limit: 5, excludeHere: true };
const room = { here: 'here', mode: 'live' } as const;
const editor = { here: null, mode: 'edit' } as const;

describe('feedSourceOf', () => {
    const parts = [
        { id: 'a::0', entityId: 'a', type: 'core:text', data: {} },
        { id: 'lively::0', entityId: 'lively', type: 'core:feed', data: { limit: 3 } },
    ];

    it('指した Entity のフィードの部品の設定（既定を補う）', () => {
        expect(feedSourceOf(parts, 'lively')).toEqual({ feed: 'instances.lively', limit: 3, excludeHere: true });
    });

    it('フィードの部品が無い Entity は null', () => {
        expect(feedSourceOf(parts, 'a')).toBeNull();
        expect(feedSourceOf(parts, 'nothing')).toBeNull();
    });
});

describe('feedBindingOf', () => {
    it('フィードを指していなければ none', () => {
        expect(feedBindingOf({ source: '', item: 1 }, config, [lively('a')], room)).toEqual({ kind: 'none' });
    });

    it('今いる所を除いて item 件目', () => {
        const items = [lively('here'), lively('a'), lively('b')];
        expect(feedBindingOf({ source: 'f', item: 2 }, config, items, room)).toMatchObject({
            kind: 'item',
            item: lively('b'),
        });
    });

    it('部屋では、読む前は pending（描かない・ポータルは押せない）、読んで件が無ければ missing', () => {
        expect(feedBindingOf({ source: 'f', item: 1 }, config, null, room)).toEqual({ kind: 'pending' });
        expect(feedBindingOf({ source: 'f', item: 2 }, config, [lively('a')], room)).toEqual({ kind: 'missing' });
    });

    it('指した部品が無い・知らないフィード・読む件数の外の件は、エディタでも見本を出さない（missing）', () => {
        expect(feedBindingOf({ source: 'f', item: 1 }, null, [], editor)).toEqual({ kind: 'missing' });
        expect(feedBindingOf({ source: 'f', item: 1 }, { ...config, feed: 'notes.public' }, [], editor)).toEqual({
            kind: 'missing',
        });
        expect(feedBindingOf({ source: 'f', item: 6 }, config, [], editor)).toEqual({ kind: 'missing' });
        expect(feedBindingOf({ source: 'f', item: 6 }, config, [lively('a')], room)).toEqual({ kind: 'missing' });
    });

    it('上限を超える読む件数は丸めて比べる（21 件目は出ない）', () => {
        expect(feedBindingOf({ source: 'f', item: 21 }, { ...config, limit: 50 }, [], editor)).toEqual({
            kind: 'missing',
        });
        expect(feedBindingOf({ source: 'f', item: 20 }, { ...config, limit: 50 }, [], editor)).toMatchObject({
            kind: 'item',
            sample: true,
        });
    });

    it('エディタでは、読む前・件が無いときに見本を出す', () => {
        const sample = { kind: 'item', feed: 'instances.lively', item: FEED_SAMPLES['instances.lively'], sample: true };
        expect(feedBindingOf({ source: 'f', item: 4 }, config, [], editor)).toEqual(sample);
        expect(feedBindingOf({ source: 'f', item: 1 }, config, null, editor)).toEqual(sample);
    });

    it('撮るときは今の値も見本も描かない（pending）', () => {
        const capture = { here: null, mode: 'capture' } as const;
        expect(feedBindingOf({ source: 'f', item: 1 }, config, [lively('a')], capture)).toEqual({ kind: 'pending' });
    });

    it('見せている件は本物の件だけ', () => {
        expect(shownItem(feedBindingOf({ source: 'f', item: 1 }, config, [lively('a')], room))).toEqual(lively('a'));
        expect(shownItem(feedBindingOf({ source: 'f', item: 1 }, config, [], editor))).toBeNull();
        expect(shownItem({ kind: 'pending' })).toBeNull();
    });
});
