/**
 * Worker の PORTAL_TRAVEL を処理する（React 非依存の本体。useModHostServices が束ねる）。
 *
 * 本体の確かめる画面を mod に続けて出させない:
 * - 確かめる画面は 1 つのページで 1 つだけ（どの mod の頼みでも、流れの途中なら断る）
 * - 同じ mod は、前の流れが終わってから {@link PORTAL_TRAVEL_COOLDOWN_MS} の間は頼めない（断られてすぐ出し直させない）
 * 中身（ID の形・名前）は sandbox が確かめてから届く。
 */
import { UbiError, UbiErrorCode } from '@ubichill/shared';

/** 同じ mod が、前の流れが終わってから次に頼めるまでの間（ms） */
export const PORTAL_TRAVEL_COOLDOWN_MS = 3_000;

export type PortalTravelRefusal = 'busy' | 'cooldown';

/** 頼みを断る理由。受け付けるなら null（純粋） */
export function portalTravelRefusal(
    state: { travelling: boolean; lastEndedAt: number | undefined },
    now: number,
    cooldownMs: number = PORTAL_TRAVEL_COOLDOWN_MS,
): PortalTravelRefusal | null {
    if (state.travelling) return 'busy';
    // 時計が戻った（差が負）ときは受け付ける（待ち続けて二度と頼めなくならないように）
    const sinceEnd = state.lastEndedAt === undefined ? Number.POSITIVE_INFINITY : now - state.lastEndedAt;
    if (sinceEnd >= 0 && sinceEnd < cooldownMs) return 'cooldown';
    return null;
}

/** 受け付けた頼み。流れが終わったら finish を呼ぶ（何度呼んでも 1 回と同じ） */
export interface PortalTravelTicket {
    finish(): void;
}

/** ページで 1 つ。mod（key）ごとの最後の流れの終わりと、流れの途中かを持つ */
export interface PortalGate {
    begin(key: string): PortalTravelTicket | PortalTravelRefusal;
}

export function createPortalGate(
    now: () => number = () => performance.now(),
    cooldownMs = PORTAL_TRAVEL_COOLDOWN_MS,
): PortalGate {
    const state = { travelling: false };
    const endedAt = new Map<string, number>();
    return {
        begin(key) {
            const refusal = portalTravelRefusal(
                { travelling: state.travelling, lastEndedAt: endedAt.get(key) },
                now(),
                cooldownMs,
            );
            if (refusal) return refusal;
            state.travelling = true;
            const ticket = { finished: false };
            return {
                finish() {
                    if (ticket.finished) return;
                    ticket.finished = true;
                    state.travelling = false;
                    endedAt.set(key, now());
                },
            };
        },
    };
}

/** 見る人をこのサーバーのインスタンスへ移す流れ（確かめる画面を含む）。移ったら true、移らずに終わったら false */
export type TravelToInstance = (instanceId: string, label: string | null) => Promise<boolean>;

export type ModPortalHandler = (instanceId: string, options: { label: string | null }) => Promise<void>;

const REFUSAL_MESSAGES: Record<PortalTravelRefusal, string> = {
    busy: 'ほかのインスタンスへ移るかを確かめている途中です',
    cooldown: '前の案内が終わったばかりです。少し待ってから頼み直してください',
};

export function createModPortal({
    travel,
    gate,
    key,
}: {
    /** 移る流れ。この画面で移れない（world.html・エディタ）なら null */
    travel: TravelToInstance | null;
    gate: PortalGate;
    /** 待ち時間を数える単位（mod の権限の対象 = 作者＋mod の ID） */
    key: string;
}): ModPortalHandler {
    return async (instanceId, { label }) => {
        if (!travel) {
            throw new UbiError(UbiErrorCode.PORTAL_UNAVAILABLE, 'この画面ではほかのインスタンスへ移れません');
        }
        const ticket = gate.begin(key);
        if (typeof ticket === 'string') throw new UbiError(UbiErrorCode.PORTAL_BUSY, REFUSAL_MESSAGES[ticket]);
        const moved = await travel(instanceId, label).finally(() => ticket.finish());
        // 移る流れは今のインスタンスを出てから終わり、Worker が止まるのはその後の描画。止まる前に応答を返すと、
        // mod が「移らなかった」と読んでしまうので、移ったら応答しない（Worker を止めると待つのも終わる）
        if (moved) await new Promise<never>(() => {});
    };
}
