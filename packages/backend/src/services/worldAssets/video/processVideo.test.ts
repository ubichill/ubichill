import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { processVideo, sniffVideo, type VideoSniff } from './processVideo';
import { box, concat, contains, ftyp, sampleMp4, sampleWebm, trak } from './videoFixtures';

const LIMITS = { maxBytes: 50 * 1024 * 1024 };

const sniffed = (bytes: Uint8Array): VideoSniff => {
    const sniff = sniffVideo(bytes);
    if (!sniff) throw new Error('動画として見分けられない');
    return sniff;
};

describe('processVideo', () => {
    it('MP4・WebM のメタデータを消し、消した後の中身のハッシュと大きさを返す。送られたバイト列は変えない', () => {
        for (const [input, contentType, size] of [
            [sampleMp4().bytes, 'video/mp4', { width: 1920, height: 1080 }],
            [sampleWebm(), 'video/webm', { width: 640, height: 360 }],
        ] as const) {
            const original = input.slice();
            const result = processVideo(input, sniffed(input), LIMITS);
            if (!result.ok) throw new Error(result.message);
            expect(result.video).toMatchObject({ contentType, ...size });
            expect(result.video.bytes.length).toBe(input.length);
            expect(contains(result.video.bytes, '+35.6895')).toBe(false);
            expect(result.video.hash).toBe(createHash('sha256').update(result.video.bytes).digest('base64url'));
            expect(result.video.hash).toMatch(/^[A-Za-z0-9_-]{43}$/);
            expect(Buffer.from(input).equals(Buffer.from(original))).toBe(true);
        }
    });

    it('上限を越える動画は読む前に断り、ちょうどは通す', () => {
        const bytes = sampleWebm();
        expect(processVideo(bytes, sniffed(bytes), { maxBytes: bytes.length - 1 })).toMatchObject({
            ok: false,
            code: 'too-large',
        });
        expect(processVideo(bytes, sniffed(bytes), { maxBytes: bytes.length })).toMatchObject({ ok: true });
    });

    it('compatible の印が多すぎる MP4 は、印を読み切らずに読めないとする', () => {
        const bytes = concat(
            ftyp(
                'isom',
                Array.from({ length: 1000 }, () => 'isom'),
            ),
            box('moov', trak({ handler: 'vide', width: 2, height: 2 })),
        );
        const sniff = sniffed(bytes);
        expect(sniff).toEqual({ contentType: 'video/mp4', brands: 'too-many' });
        expect(processVideo(bytes, sniff, LIMITS)).toMatchObject({ ok: false, code: 'undecodable' });
    });
});

describe('sniffVideo', () => {
    it('先頭のバイトで入れ物を決め（拡張子・Content-Type は見ない）、HEIF・AVIF・PNG・HTML・空は動画にしない', () => {
        expect(sniffVideo(sampleMp4().bytes)).toEqual({
            contentType: 'video/mp4',
            brands: ['isom', 'isom', 'iso2', 'avc1', 'mp41'],
        });
        expect(sniffVideo(sampleWebm())).toEqual({ contentType: 'video/webm' });
        expect(sniffVideo(concat(ftyp('avif', ['avif', 'mif1', 'miaf']), box('meta')))).toBeNull();
        expect(sniffVideo(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBeNull();
        expect(sniffVideo(new TextEncoder().encode('<html><script>alert(1)</script>'))).toBeNull();
        expect(sniffVideo(new Uint8Array())).toBeNull();
        // MOV も入れ物としては動画（MP4 の検査が理由つきで断る）
        expect(sniffVideo(concat(ftyp('qt  ', ['qt  '])))).toMatchObject({ contentType: 'video/mp4' });
    });
});
