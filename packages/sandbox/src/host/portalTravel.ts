/**
 * PORTAL_TRAVEL の中身を確かめる（Worker は信頼しない）。
 * 行き先はこのサーバーのインスタンスの ID だけ（ほかのサーバーの `<ID>@<ドメイン>` は入り方が違うので、まだ受けない。docs/design/feeds.md）。
 * 名前は本体の確かめる画面に出すので、制御文字・向きを変える文字を除き、空白を詰めて短くする。
 */
import { parseRoomAddress, UbiErrorCode } from '@ubichill/shared';

/** 確かめる画面に出す名前の長さ（文字）。ポータル（core:portal）の名前と同じ */
export const PORTAL_TRAVEL_LABEL_MAX_LENGTH = 60;

export type PortalTravelRequest =
    | { ok: true; instanceId: string; label: string | null }
    | { ok: false; code: UbiErrorCode; message: string };

/** このサーバーのインスタンスの ID か（`@` の付いたほかのサーバーの住所は含めない） */
export const isLocalInstanceId = (value: unknown): value is string =>
    typeof value === 'string' && !value.includes('@') && parseRoomAddress(value, '') !== null;

/** 画面に出せる名前にする。文字が残らなければ null（本体が決めた名前を使う） */
export function portalTravelLabel(value: unknown): string | null {
    if (typeof value !== 'string') return null;
    const cleaned = value
        .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    const label = Array.from(cleaned).slice(0, PORTAL_TRAVEL_LABEL_MAX_LENGTH).join('').trimEnd();
    return label === '' ? null : label;
}

export function checkPortalTravel(payload: { instanceId?: unknown; label?: unknown }): PortalTravelRequest {
    if (!isLocalInstanceId(payload.instanceId)) {
        return {
            ok: false,
            code: UbiErrorCode.PORTAL_INVALID_INSTANCE,
            message: '行き先はこのサーバーのインスタンスの ID（英数字・-・_ の 64 文字まで）にしてください',
        };
    }
    return { ok: true, instanceId: payload.instanceId, label: portalTravelLabel(payload.label) };
}
