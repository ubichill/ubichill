import { describe, expect, it } from 'vitest';
import { CORE_ASSET_FIELDS, isVideoPageUrl, VideoDataSchema } from './index.js';

const parse = (data: unknown) => VideoDataSchema.safeParse(data);

describe('core:video の data', () => {
    it('置いた直後（空）は既定（全体を見せる・くり返す・音なし）', () => {
        expect(parse({}).data).toEqual({ src: '', fit: 'contain', loop: true, sound: false });
    });

    it('上げた動画の URL・外の動画のファイル・ワールドに含めた動画を受け、前後の空白は除く', () => {
        for (const src of [
            'https://ubi.example/api/v1/assets/abc.mp4',
            'http://cdn.example/clip.webm',
            'asset:clips/rain.mp4',
        ]) {
            expect(parse({ src }).success, src).toBe(true);
        }
        expect(parse({ src: '  asset:rain.webm ' }).data?.src).toBe('asset:rain.webm');
    });

    it('ワールドに含めた画像・URL でないもの・危ないスキームは断る', () => {
        for (const src of [
            'asset:hill.svg',
            'rain.mp4',
            'javascript:alert(1)',
            'data:video/mp4;base64,AAAA',
            'asset:../x.mp4',
        ]) {
            expect(parse({ src }).success, src).toBe(false);
        }
    });

    it('YouTube のページは流せないので、動画プレイヤーへ案内して断る（ほかのサイトのよく似た名前は通す）', () => {
        for (const src of [
            'https://www.youtube.com/watch?v=abc',
            'https://youtu.be/abc',
            'https://m.YouTube.com/watch?v=abc',
            'https://www.youtube-nocookie.com/embed/abc',
        ]) {
            const result = parse({ src });
            expect(result.success, src).toBe(false);
            expect(result.error?.issues[0]?.message).toContain('動画プレイヤー');
        }
        expect(isVideoPageUrl('https://notyoutube.com/a.mp4')).toBe(false);
        expect(isVideoPageUrl('https://youtube.com.evil.example/a.mp4')).toBe(false);
        expect(isVideoPageUrl('not a url')).toBe(false);
        // ポート・ユーザー名つきでもホストで見る
        expect(isVideoPageUrl('https://youtube.com:443/watch?v=a')).toBe(true);
        expect(isVideoPageUrl('https://youtube.com@evil.example/a.mp4')).toBe(false);
        expect(isVideoPageUrl('https://evil.example/?u=https://youtu.be/a')).toBe(false);
    });

    it('知らない項目と、真偽値でないくり返し・音は断る', () => {
        expect(parse({ src: '', autoplay: true }).success).toBe(false);
        expect(parse({ loop: 'yes' }).success).toBe(false);
        expect(parse({ sound: 1 }).success).toBe(false);
        expect(parse({ fit: 'fill' }).success).toBe(false);
    });

    it('src は素材の欄（ワールドに含める・ドライブの掃除で数える）', () => {
        expect(CORE_ASSET_FIELDS['core:video']).toEqual({ src: 'video' });
    });
});
