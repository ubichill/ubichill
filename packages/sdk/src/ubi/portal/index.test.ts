import { describe, expect, it, vi } from 'vitest';
import type { RpcFn } from '../types';
import { createPortalModule } from './index';

describe('Ubi.portal', () => {
    it('PORTAL_TRAVEL を送り、見る人が答えるまで（Host の 10 分より長く）待つ', async () => {
        const rpc = vi.fn(async () => undefined) as unknown as RpcFn & ReturnType<typeof vi.fn>;
        await expect(createPortalModule(rpc).open('room-1', { label: '夜の丘' })).resolves.toBeUndefined();
        expect(rpc).toHaveBeenCalledWith(
            { type: 'PORTAL_TRAVEL', payload: { instanceId: 'room-1', label: '夜の丘' } },
            { timeoutMs: 605_000 },
        );
    });

    it('名前を書かなければ payload に label を載せない', async () => {
        const rpc = vi.fn(async () => undefined) as unknown as RpcFn & ReturnType<typeof vi.fn>;
        await createPortalModule(rpc).open('room-1');
        expect(rpc.mock.calls[0]?.[0]).toEqual({ type: 'PORTAL_TRAVEL', payload: { instanceId: 'room-1' } });
    });

    it('Host の断り（UbiError）はそのまま mod に返す', async () => {
        const error = Object.assign(new Error('busy'), { code: 'PORTAL_BUSY' });
        const rpc = vi.fn(async () => {
            throw error;
        }) as unknown as RpcFn;
        await expect(createPortalModule(rpc).open('room-1')).rejects.toBe(error);
    });
});
