import { describe, expect, it, vi } from 'vitest';
import type { RpcFn } from '../types';
import { createFeedModule } from './index';

const rpcReturning = (value: unknown) => vi.fn(async () => value) as unknown as RpcFn & ReturnType<typeof vi.fn>;

describe('Ubi.feed', () => {
    it('FEED_READ を送り、Host の制限時間（15 秒）より長く待つ', async () => {
        const items = [{ id: 'room-1', worldId: 'w', worldName: '丘', people: 3, capacity: 10 }];
        const rpc = rpcReturning(items);
        const result = await createFeedModule(rpc).read('instances.lively', { limit: 3 });
        expect(result).toBe(items);
        expect(rpc).toHaveBeenCalledWith(
            { type: 'FEED_READ', payload: { name: 'instances.lively', limit: 3 } },
            { timeoutMs: 20_000 },
        );
    });

    it('件数を書かなければ payload に limit を載せない（既定は Host が決める）', async () => {
        const rpc = rpcReturning([]);
        await createFeedModule(rpc).read('instances.lively');
        expect(rpc.mock.calls[0]?.[0]).toEqual({ type: 'FEED_READ', payload: { name: 'instances.lively' } });
    });
});
