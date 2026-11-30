import { describe, expect, it } from 'vitest';
import type { Instance } from '../schemas/instance.schema';
import {
    FEED_NAMES,
    FEED_TEXT_FIELDS,
    FEEDS,
    feedItemImage,
    feedItemValues,
    feedLimit,
    feedReadCount,
    LIVELY_MIN_PEOPLE,
    livelyInstances,
    modCanReadFeed,
    pickFeedItem,
} from './feeds';

const instance = (id: string, people: number, overrides: Partial<Instance> = {}): Instance => ({
    id,
    status: 'active',
    leaderId: 'u1',
    createdAt: '2026-11-30T00:00:00.000Z',
    expiresAt: null,
    world: { id: `w-${id}`, version: '1.0.0', displayName: `World ${id}`, authorId: 'a', mods: [] },
    access: { type: 'public', tags: [] },
    stats: { currentUsers: people, maxUsers: 10 },
    connection: { url: 'wss://x', namespace: '/' },
    canJoin: true,
    ...overrides,
});

describe('FEEDS', () => {
    it('本体の部品が名前で指すフィードは、どれも決まり（scope）を持つ', () => {
        expect(Object.keys(FEEDS).sort()).toEqual([...FEED_NAMES].sort());
    });

    it('mod が読めるのは公開のフィードだけ', () => {
        expect(modCanReadFeed('instances.lively')).toBe(true);
    });
});

describe('feedLimit', () => {
    it('書いていない・壊れた値は既定、範囲の外は 1〜上限に収める', () => {
        expect(feedLimit('instances.lively', undefined)).toBe(5);
        expect(feedLimit('instances.lively', Number.NaN)).toBe(5);
        expect(feedLimit('instances.lively', 0)).toBe(1);
        expect(feedLimit('instances.lively', -3)).toBe(1);
        expect(feedLimit('instances.lively', 2.9)).toBe(2);
        expect(feedLimit('instances.lively', 999)).toBe(FEEDS['instances.lively'].maxLimit);
    });
});

describe('livelyInstances', () => {
    it('2 人以上いるパブリックのインスタンスを、人数の多い順に', () => {
        const result = livelyInstances([instance('a', 2), instance('b', 5), instance('c', 3)], 5);
        expect(result.map((item) => item.id)).toEqual(['b', 'c', 'a']);
        expect(result[0]).toEqual({ id: 'b', worldId: 'w-b', worldName: 'World b', people: 5, capacity: 10 });
    });

    it('1 人のインスタンス・満員・入れない・公開でない・閉じかけ・ほかのサーバーのものは入れない', () => {
        const excluded = [
            instance('alone', LIVELY_MIN_PEOPLE - 1),
            instance('full', 10),
            instance('fullStatus', 4, { status: 'full' }),
            instance('closing', 4, { status: 'closing' }),
            instance('privateWorld', 4, {
                world: { id: 'w', version: '1.0.0', displayName: 'P', authorId: 'a', mods: [], visibility: 'private' },
            }),
            instance('friends', 4, { access: { type: 'friend_plus', tags: [] } }),
            instance('remote', 4, { remote: { domain: 'b.example', url: 'https://b.example' } }),
        ];
        expect(livelyInstances([...excluded, instance('ok', 2)], 10).map((item) => item.id)).toEqual(['ok']);
    });

    it('ログインしていない人から見た一覧（だれも入れない canJoin: false）からでも選ぶ', () => {
        const anonymous = [instance('a', 3, { canJoin: false }), instance('b', 2, { canJoin: false })];
        expect(livelyInstances(anonymous, 5).map((item) => item.id)).toEqual(['a', 'b']);
    });

    it('同じ人数なら新しく作った方を先にし、作った時刻も同じなら ID の順（並びがちらつかない）', () => {
        const older = instance('older', 3, { createdAt: '2026-11-29T00:00:00.000Z' });
        const newer = instance('newer', 3, { createdAt: '2026-11-30T00:00:00.000Z' });
        const twinB = instance('twin-b', 3, { createdAt: '2026-11-28T00:00:00.000Z' });
        const twinA = instance('twin-a', 3, { createdAt: '2026-11-28T00:00:00.000Z' });
        expect(livelyInstances([older, twinB, newer, twinA], 10).map((item) => item.id)).toEqual([
            'newer',
            'older',
            'twin-a',
            'twin-b',
        ]);
    });

    it('件数で切り、サムネイルは有るときだけ載せる', () => {
        const withThumbnail = instance('t', 4, {
            world: {
                id: 'w',
                version: '1.0.0',
                displayName: 'T',
                thumbnail: 'https://x/t.png',
                authorId: 'a',
                mods: [],
            },
        });
        const result = livelyInstances([withThumbnail, instance('a', 3), instance('b', 2)], 2);
        expect(result.map((item) => item.id)).toEqual(['t', 'a']);
        expect(result[0]?.thumbnail).toBe('https://x/t.png');
        expect(result[1]).not.toHaveProperty('thumbnail');
    });
});

describe('pickFeedItem', () => {
    const items = [{ id: 'here' }, { id: 'a' }, { id: 'b' }];

    it('今いる所を除いてから、1 から数える', () => {
        expect(pickFeedItem(items, { here: 'here', excludeHere: true, item: 1, limit: 5 })).toEqual({ id: 'a' });
        expect(pickFeedItem(items, { here: 'here', excludeHere: true, item: 2, limit: 5 })).toEqual({ id: 'b' });
        expect(pickFeedItem(items, { here: 'here', excludeHere: true, item: 3, limit: 5 })).toBeNull();
    });

    it('除かない設定なら今いる所も数える。今いる所が分からない（エディタ）ときは何も除かない', () => {
        expect(pickFeedItem(items, { here: 'here', excludeHere: false, item: 1, limit: 5 })).toEqual({ id: 'here' });
        expect(pickFeedItem(items, { here: null, excludeHere: true, item: 1, limit: 5 })).toEqual({ id: 'here' });
    });

    it('今いる所を除いた後で limit 件に切る（多めに読んでも limit を超えて見せない）', () => {
        const read = [{ id: 'here' }, { id: 'a' }, { id: 'b' }, { id: 'c' }];
        expect(pickFeedItem(read, { here: 'here', excludeHere: true, item: 2, limit: 2 })).toEqual({ id: 'b' });
        expect(pickFeedItem(read, { here: 'here', excludeHere: true, item: 3, limit: 2 })).toBeNull();
        expect(feedReadCount(2, true)).toBe(3);
        expect(feedReadCount(2, false)).toBe(2);
    });

    it('0 以下・件数を超える番号は null', () => {
        expect(pickFeedItem(items, { here: null, excludeHere: false, item: 0, limit: 5 })).toBeNull();
        expect(pickFeedItem([], { here: null, excludeHere: false, item: 1, limit: 5 })).toBeNull();
    });
});

describe('差し込める値と画像', () => {
    const item = {
        id: 'i',
        worldId: 'w',
        worldName: '夜のカフェ',
        thumbnail: 'https://x/t.png',
        people: 7,
        capacity: 20,
    };

    it('エディタに出す名前の値だけを渡す（ID などは渡さない）', () => {
        expect(feedItemValues('instances.lively', item)).toEqual({ worldName: '夜のカフェ', people: 7, capacity: 20 });
        expect(FEED_TEXT_FIELDS['instances.lively'].map((field) => field.key)).toEqual([
            'worldName',
            'people',
            'capacity',
        ]);
    });

    it('画像はワールドのサムネイル（無ければ undefined）', () => {
        expect(feedItemImage('instances.lively', item)).toBe('https://x/t.png');
        const { thumbnail: _thumbnail, ...withoutThumbnail } = item;
        expect(feedItemImage('instances.lively', withoutThumbnail)).toBeUndefined();
    });
});
