import { describe, expect, it } from 'vitest';
import {
    checkPortalTravel,
    isLocalInstanceId,
    PORTAL_TRAVEL_LABEL_MAX_LENGTH,
    portalTravelLabel,
} from './portalTravel';

describe('isLocalInstanceId', () => {
    it('このサーバーのインスタンスの ID（nanoid・UUID）だけを通す', () => {
        expect(isLocalInstanceId('V1StGXR8_Z5jdHi6B-myT')).toBe(true);
        expect(isLocalInstanceId('3f2c1b7e-8a4d-4e2b-9c1a-0d5e6f7a8b9c')).toBe(true);
        expect(isLocalInstanceId('a'.repeat(64))).toBe(true);
    });

    it('ほかのサーバーの住所・パス・URL・空・長すぎる・文字列でないものは通さない', () => {
        for (const value of [
            'room@b.example',
            'room@',
            '@b.example',
            '../room',
            'room/../../admin',
            'room?x=1',
            'room#x',
            'https://b.example/instance/room',
            'room id',
            '',
            'a'.repeat(65),
            null,
            42,
            ['room'],
        ]) {
            expect(isLocalInstanceId(value), String(value)).toBe(false);
        }
    });
});

describe('portalTravelLabel', () => {
    it('改行・制御文字・向きを変える文字を除き、空白を詰める', () => {
        expect(portalTravelLabel('  夜の\n\t丘 ')).toBe('夜の 丘');
        // U+202E（右から左へ）で「ホーム」に見せかける・ゼロ幅の文字で区切る
        expect(portalTravelLabel('‮ムーホ​')).toBe('ムーホ');
        expect(portalTravelLabel('a\u0000b c')).toBe('a b c');
    });

    it('長い名前は文字（サロゲートペアを割らない）で切る', () => {
        const label = portalTravelLabel('🌙'.repeat(100));
        expect(Array.from(label ?? '')).toHaveLength(PORTAL_TRAVEL_LABEL_MAX_LENGTH);
        expect(label?.endsWith('🌙')).toBe(true);
    });

    it('文字が残らない・文字列でないなら null（本体が決めた名前を使う）', () => {
        expect(portalTravelLabel(' \n​ ')).toBeNull();
        expect(portalTravelLabel('')).toBeNull();
        expect(portalTravelLabel(undefined)).toBeNull();
        expect(portalTravelLabel({ toString: () => 'x' })).toBeNull();
    });
});

describe('checkPortalTravel', () => {
    it('ID が正しければ整えた名前と一緒に通す', () => {
        expect(checkPortalTravel({ instanceId: 'room-1', label: ' 広場 ' })).toEqual({
            ok: true,
            instanceId: 'room-1',
            label: '広場',
        });
        expect(checkPortalTravel({ instanceId: 'room-1' })).toEqual({ ok: true, instanceId: 'room-1', label: null });
    });

    it('ID の形が違えば PORTAL_INVALID_INSTANCE', () => {
        expect(checkPortalTravel({ instanceId: 'room@b.example', label: 'x' })).toMatchObject({
            ok: false,
            code: 'PORTAL_INVALID_INSTANCE',
        });
    });
});
