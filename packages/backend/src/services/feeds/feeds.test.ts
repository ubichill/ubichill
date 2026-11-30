import type { Instance } from '@ubichill/shared';
import { describe, expect, it, vi } from 'vitest';
import { createFeeds, FEED_FAILURE_CACHE_MS, FEED_SERVE_CACHE_MS } from './feeds';

const instance = (id: string, people: number): Instance => ({
    id,
    status: 'active',
    leaderId: 'u1',
    createdAt: '2026-11-30T00:00:00.000Z',
    expiresAt: null,
    world: { id: `w-${id}`, version: '1.0.0', displayName: `World ${id}`, authorId: 'a', mods: [] },
    access: { type: 'public', tags: [] },
    stats: { currentUsers: people, maxUsers: 30 },
    connection: { url: 'wss://x', namespace: '/' },
    canJoin: true,
});

const setup = (instances: () => Promise<Instance[]>) => {
    const clock = { now: 0 };
    const publicInstances = vi.fn(instances);
    return { feeds: createFeeds({ publicInstances, now: () => clock.now }), publicInstances, clock };
};

describe('createFeeds', () => {
    it('にぎわっているインスタンスを人数の多い順に、件数で切って返す', async () => {
        const { feeds } = setup(async () => [instance('a', 2), instance('b', 9), instance('c', 4)]);
        expect((await feeds.read('instances.lively', 2)).map((item) => item.id)).toEqual(['b', 'c']);
        expect((await feeds.read('instances.lively', undefined)).map((item) => item.id)).toEqual(['b', 'c', 'a']);
    });

    it('件数が違っても、少しの間は一覧を引き直さない（同時の要求も 1 回）', async () => {
        const { feeds, publicInstances, clock } = setup(async () => [instance('a', 3)]);
        await Promise.all([feeds.read('instances.lively', 1), feeds.read('instances.lively', 5)]);
        clock.now = FEED_SERVE_CACHE_MS - 1;
        await feeds.read('instances.lively', 3);
        expect(publicInstances).toHaveBeenCalledTimes(1);
        clock.now = FEED_SERVE_CACHE_MS;
        await feeds.read('instances.lively', 3);
        expect(publicInstances).toHaveBeenCalledTimes(2);
    });

    it('上限より多くは返さない（20 件を超えるインスタンスがあっても）', async () => {
        const many = Array.from({ length: 40 }, (_, i) => instance(`i${String(i).padStart(2, '0')}`, 2 + i));
        const { feeds } = setup(async () => many);
        expect(await feeds.read('instances.lively', 999)).toHaveLength(20);
    });

    it('引けなかったことは少しの間だけ覚え（DB が落ちている間に要求のたびに引かない）、過ぎたら引き直す', async () => {
        const responses = [Promise.reject(new Error('db down')), Promise.resolve([instance('a', 2)])];
        const { feeds, publicInstances, clock } = setup(() => responses.shift() ?? Promise.resolve([]));
        await expect(feeds.read('instances.lively', 5)).rejects.toThrow('db down');
        clock.now = FEED_FAILURE_CACHE_MS - 1;
        await expect(feeds.read('instances.lively', 5)).rejects.toThrow('db down');
        expect(publicInstances).toHaveBeenCalledTimes(1);
        clock.now = FEED_FAILURE_CACHE_MS;
        expect((await feeds.read('instances.lively', 5)).map((item) => item.id)).toEqual(['a']);
    });

    it('使い回す時間は作り終えたときから数える（作るのが遅くても、すぐに作り直さない）', async () => {
        const gate = Promise.withResolvers<Instance[]>();
        const { feeds, publicInstances, clock } = setup(() => gate.promise);
        const first = feeds.read('instances.lively', 5);
        clock.now = 30_000;
        gate.resolve([instance('a', 2)]);
        await first;
        clock.now = 30_000 + FEED_SERVE_CACHE_MS - 1;
        await feeds.read('instances.lively', 5);
        expect(publicInstances).toHaveBeenCalledTimes(1);
    });
});
