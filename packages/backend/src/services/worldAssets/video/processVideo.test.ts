import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { processVideo, videoContainerOf } from './processVideo';
import { box, concat, contains, ftyp, sampleMp4, sampleWebm } from './videoFixtures';

const LIMITS = { maxBytes: 50 * 1024 * 1024 };

describe('processVideo', () => {
    it('MP4・WebM のメタデータを消し、消した後の中身のハッシュと大きさを返す。送られたバイト列は変えない', () => {
        for (const [input, contentType, size] of [
            [sampleMp4().bytes, 'video/mp4', { width: 1920, height: 1080 }],
            [sampleWebm(), 'video/webm', { width: 640, height: 360 }],
        ] as const) {
            const original = input.slice();
            const result = processVideo(input, LIMITS);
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
        expect(processVideo(bytes, { maxBytes: bytes.length - 1 })).toMatchObject({ ok: false, code: 'too-large' });
        expect(processVideo(bytes, { maxBytes: bytes.length })).toMatchObject({ ok: true });
    });

    it('拡張子・Content-Type ではなく中身で決める（動画の入れ物でなければ断る）', () => {
        expect(processVideo(new TextEncoder().encode('<html><script>alert(1)</script>'), LIMITS)).toMatchObject({
            ok: false,
            code: 'unsupported',
        });
    });
});

describe('videoContainerOf', () => {
    it('先頭のバイトで入れ物を決め、HEIF・AVIF・PNG・空は動画にしない', () => {
        expect(videoContainerOf(sampleMp4().bytes)).toBe('video/mp4');
        expect(videoContainerOf(sampleWebm())).toBe('video/webm');
        expect(videoContainerOf(concat(ftyp('avif', ['avif', 'mif1', 'miaf']), box('meta')))).toBeNull();
        expect(videoContainerOf(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBeNull();
        expect(videoContainerOf(new Uint8Array())).toBeNull();
    });
});
