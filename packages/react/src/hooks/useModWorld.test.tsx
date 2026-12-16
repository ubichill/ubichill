// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import type { ClientToServerEvents, ComponentInstance } from '@ubichill/shared';
import { expect, it, vi } from 'vitest';
import { useModWorld } from './useModWorld';
import { WorldProvider } from './useWorld';

const socket = vi.hoisted(() => ({
    id: 'alice',
    on: vi.fn(),
    off: vi.fn(),
    emit: vi.fn<(event: 'entity:create', ...args: Parameters<ClientToServerEvents['entity:create']>) => void>(),
}));

vi.mock('./useSocket', () => ({
    useSocket: () => ({ socket, isConnected: true, currentUser: { id: 'alice' } }),
}));

it('spawn で指定した親子関係を送信し、作成された子を親のスコープから読める', async () => {
    const entity: Omit<ComponentInstance, 'id'> = {
        type: 'pen:stroke',
        entityId: 'stroke',
        parentEntityId: 'pen',
        ownerId: null,
        lockedBy: null,
        transform: { x: 0, y: 0, z: 0, w: 0, h: 0, scale: 1, rotation: 0 },
        data: {},
    };
    const payload = { ...entity, ownerId: 'alice' };
    const created = { ...payload, id: 'component-1' };
    socket.emit.mockImplementationOnce((_event, _payload, reply) => reply({ success: true, entity: created }));
    const { result } = renderHook(() => useModWorld('subtree', 'pen'), { wrapper: WorldProvider });

    await act(async () => {
        await expect(result.current.onCreateEntity?.(entity)).resolves.toEqual(created);
    });

    expect(socket.emit).toHaveBeenCalledExactlyOnceWith('entity:create', payload, expect.any(Function));
    expect(result.current.onGetEntity?.(created.id)).toEqual(created);
});
