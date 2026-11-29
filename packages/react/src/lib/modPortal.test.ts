import { UbiErrorCode } from '@ubichill/shared';
import { describe, expect, it, vi } from 'vitest';
import {
    createModPortal,
    createPortalGate,
    PORTAL_TRAVEL_COOLDOWN_MS,
    portalTravelRefusal,
    type TravelToInstance,
} from './modPortal';

describe('portalTravelRefusal', () => {
    it('流れの途中なら busy、終わってから待ち時間の間は cooldown、過ぎれば受け付ける', () => {
        expect(portalTravelRefusal({ travelling: true, lastEndedAt: undefined }, 0)).toBe('busy');
        expect(portalTravelRefusal({ travelling: false, lastEndedAt: 1_000 }, 1_000)).toBe('cooldown');
        expect(
            portalTravelRefusal({ travelling: false, lastEndedAt: 1_000 }, 1_000 + PORTAL_TRAVEL_COOLDOWN_MS - 1),
        ).toBe('cooldown');
        expect(
            portalTravelRefusal({ travelling: false, lastEndedAt: 1_000 }, 1_000 + PORTAL_TRAVEL_COOLDOWN_MS),
        ).toBeNull();
        expect(portalTravelRefusal({ travelling: false, lastEndedAt: undefined }, 0)).toBeNull();
    });

    it('時計が戻った（終わった時刻より前）ときは受け付ける（待ち続けて二度と頼めなくならない）', () => {
        expect(portalTravelRefusal({ travelling: false, lastEndedAt: 5_000 }, 4_000)).toBeNull();
    });
});

// 既定は「移らずに終わった」（断った・入れなかった）
function setup(travel: TravelToInstance | null = vi.fn(async () => false)) {
    const clock = { now: 10_000 };
    const gate = createPortalGate(() => clock.now);
    const portal = (key = 'alice@example.com/board') => createModPortal({ travel, gate, key });
    return { clock, gate, portal, travel };
}

describe('createModPortal', () => {
    it('移る流れに ID と名前を渡し、流れが終わったら解決する', async () => {
        const { portal, travel } = setup();
        await expect(portal()('room-1', { label: '丘' })).resolves.toBeUndefined();
        expect(travel).toHaveBeenCalledWith('room-1', '丘');
    });

    it('移れない画面では門を通らずに PORTAL_UNAVAILABLE（待ち時間も数えない）', async () => {
        const { portal, gate } = setup(null);
        await expect(portal()('room-1', { label: null })).rejects.toMatchObject({
            code: UbiErrorCode.PORTAL_UNAVAILABLE,
        });
        expect(typeof gate.begin('alice@example.com/board')).toBe('object');
    });

    it('確かめる画面が出ている間は、同じ mod もほかの mod も PORTAL_BUSY（画面を重ねない）', async () => {
        const answer = Promise.withResolvers<boolean>();
        const travel = vi.fn(() => answer.promise);
        const { portal } = setup(travel);
        const first = portal('alice@example.com/board')('room-1', { label: null });
        await expect(portal('alice@example.com/board')('room-2', { label: null })).rejects.toMatchObject({
            code: UbiErrorCode.PORTAL_BUSY,
        });
        await expect(portal('bob@example.com/map')('room-3', { label: null })).rejects.toMatchObject({
            code: UbiErrorCode.PORTAL_BUSY,
        });
        answer.resolve(false);
        await first;
        expect(travel).toHaveBeenCalledTimes(1);
    });

    it('断られた（流れが終わった）直後に出し直させない。待ち時間は mod ごとで、過ぎれば頼める', async () => {
        const { portal, clock, travel } = setup();
        await portal('alice@example.com/board')('room-1', { label: null });
        clock.now += PORTAL_TRAVEL_COOLDOWN_MS - 1;
        await expect(portal('alice@example.com/board')('room-1', { label: null })).rejects.toMatchObject({
            code: UbiErrorCode.PORTAL_BUSY,
        });
        // ほかの mod は待たない
        await expect(portal('bob@example.com/map')('room-2', { label: null })).resolves.toBeUndefined();
        clock.now += 1;
        await expect(portal('alice@example.com/board')('room-1', { label: null })).resolves.toBeUndefined();
        expect(travel).toHaveBeenCalledTimes(3);
    });

    it('同じ mod の Worker がいくつあっても（同じ key）待ち時間を共有する', async () => {
        const { gate, travel, clock } = setup();
        const a = createModPortal({ travel, gate, key: 'alice@example.com/board' });
        const b = createModPortal({ travel, gate, key: 'alice@example.com/board' });
        await a('room-1', { label: null });
        clock.now += 1_000;
        await expect(b('room-1', { label: null })).rejects.toMatchObject({ code: UbiErrorCode.PORTAL_BUSY });
    });

    it('移ったら応答しない（Worker がまもなく止まる）。門は開ける', async () => {
        // room-1 へは移り、ほかは移らずに終わる
        const { portal, clock } = setup(vi.fn(async (instanceId: string) => instanceId === 'room-1'));
        const settled = vi.fn();
        void portal()('room-1', { label: null }).then(settled, settled);
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(settled).not.toHaveBeenCalled();
        clock.now += PORTAL_TRAVEL_COOLDOWN_MS;
        await expect(portal('bob@example.com/map')('room-2', { label: null })).resolves.toBeUndefined();
    });

    it('移る流れが失敗しても門を開ける（次の頼みが永久に busy にならない）', async () => {
        const failing = vi.fn(async () => {
            throw new Error('通信の失敗');
        });
        const { portal, clock } = setup(failing);
        await expect(portal()('room-1', { label: null })).rejects.toThrow('通信の失敗');
        clock.now += PORTAL_TRAVEL_COOLDOWN_MS;
        await expect(portal()('room-1', { label: null })).rejects.toThrow('通信の失敗');
        expect(failing).toHaveBeenCalledTimes(2);
    });
});

describe('createPortalGate', () => {
    it('finish を何度呼んでも、終わった時刻は最初の 1 回', () => {
        const clock = { now: 0 };
        const gate = createPortalGate(() => clock.now);
        const ticket = gate.begin('m');
        if (typeof ticket === 'string') throw new Error('受け付けられませんでした');
        ticket.finish();
        clock.now = 2_000;
        ticket.finish();
        clock.now = PORTAL_TRAVEL_COOLDOWN_MS;
        expect(typeof gate.begin('m')).toBe('object');
    });
});
