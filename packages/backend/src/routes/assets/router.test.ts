import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
    WORLD_ASSET_MAX_BYTES,
    WORLD_ASSET_VIDEO_MAX_BYTES,
    type WorldAsset,
    type WorldAssetContentType,
} from '@ubichill/shared';
import express, { type RequestHandler } from 'express';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorldAssetOutcome } from '../../services/worldAssets/worldAssets';
import { ASSET_READ_CHUNK_BYTES, createAssetsRouter } from './router';

const IMAGE = 'b'.repeat(43);
const VIDEO = 'v'.repeat(43);
const BIG = 'g'.repeat(43);
const GONE = 'x'.repeat(43);
const HALF = 'h'.repeat(43);
const BROKEN_DB = 'd'.repeat(43);

/** `x-user` でログインの扱い */
const requireAuth: RequestHandler = (req, res, next) => {
    const id = req.get('x-user');
    if (!id) return void res.status(401).json({ error: 'Unauthorized' });
    (req as unknown as { user: { id: string } }).user = { id };
    next();
};
const pass: RequestHandler = (_req, _res, next) => next();

const pattern = (length: number) => Uint8Array.from({ length }, (_, n) => (n * 7) % 251);
const stored = new Map<string, { contentType: WorldAssetContentType; bytes: Uint8Array }>([
    [IMAGE, { contentType: 'image/webp', bytes: Uint8Array.from([82, 73, 70, 70]) }],
    [VIDEO, { contentType: 'video/mp4', bytes: pattern(1000) }],
    [BIG, { contentType: 'video/webm', bytes: pattern(2 * ASSET_READ_CHUNK_BYTES + 12_345) }],
    // 大きさを引いた後に消された
    [GONE, { contentType: 'video/webm', bytes: pattern(10) }],
    // 最初の分を送った後に消された
    [HALF, { contentType: 'video/webm', bytes: pattern(2 * ASSET_READ_CHUNK_BYTES) }],
    // 大きさは引けたが、中身を読むと DB が失敗する
    [BROKEN_DB, { contentType: 'video/mp4', bytes: pattern(10) }],
]);

const assets = {
    upload: vi.fn(
        async (_ownerId: string, input: Uint8Array): Promise<WorldAssetOutcome<WorldAsset>> =>
            input.byteLength > 0
                ? {
                      ok: true as const,
                      value: {
                          hash: IMAGE,
                          url: `https://ubi.example/api/v1/assets/${IMAGE}.webp`,
                          contentType: 'image/webp' as const,
                          animated: false,
                          width: 1,
                          height: 1,
                          bytes: 3,
                          createdAt: '',
                      },
                  }
                : { ok: false as const, status: 400 as const, code: 'empty' as const, error: '画像が空です' },
    ),
    remove: vi.fn(async (): Promise<WorldAssetOutcome<null>> => ({ ok: true, value: null })),
    // full の容量はいっぱい
    admit: vi.fn(
        async (ownerId: string, _declared: { bytes: number; video: boolean }): Promise<WorldAssetOutcome<null>> =>
            ownerId === 'full'
                ? { ok: false, status: 409, code: 'quota-exceeded', error: '容量に入りません' }
                : { ok: true, value: null },
    ),
    head: vi.fn(async (hash: string) => {
        const asset = stored.get(hash);
        return asset && { hash, contentType: asset.contentType, byteSize: asset.bytes.byteLength };
    }),
    read: vi.fn(async (hash: string, offset: number, length: number) => {
        if (hash === BROKEN_DB) throw new Error('connection terminated');
        return hash === GONE || (hash === HALF && offset > 0)
            ? undefined
            : stored.get(hash)?.bytes.slice(offset, offset + length);
    }),
};

const app = express();
app.use(
    '/api/v1/assets',
    createAssetsRouter({ requireAuth, uploadLimiter: pass, uploadSlots: pass, deleteLimiter: pass, assets }),
);
const server = createServer(app);
const url = (path: string) => `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/assets${path}`;

beforeAll(() => new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve)));
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));
beforeEach(() => {
    assets.read.mockClear();
});

const bytesOf = async (res: Response) => new Uint8Array(await res.arrayBuffer());

describe('assets router', () => {
    it('ログインしていれば上げられ、201 で置いた素材を返す', async () => {
        const anonymous = await fetch(url('/'), {
            method: 'POST',
            headers: { 'content-type': 'image/png' },
            body: new Uint8Array([1]),
        });
        expect(anonymous.status).toBe(401);
        const res = await fetch(url('/'), {
            method: 'POST',
            headers: { 'content-type': 'image/png', 'x-user': 'alice' },
            body: new Uint8Array([1, 2, 3]),
        });
        expect(res.status).toBe(201);
        expect(await res.json()).toMatchObject({ hash: IMAGE });
        expect(assets.upload).toHaveBeenCalledWith('alice', new Uint8Array([1, 2, 3]));
    });

    it('動画・種類の分からないバイト列も受け取って中身で決めさせる。画像でも動画でもない種類は受け取らない', async () => {
        for (const type of ['video/mp4', 'video/webm', 'video/quicktime', 'application/octet-stream']) {
            const res = await fetch(url('/'), {
                method: 'POST',
                headers: { 'content-type': type, 'x-user': 'alice' },
                body: new Uint8Array([9]),
            });
            expect(res.status).toBe(201);
        }
        const json = await fetch(url('/'), {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-user': 'alice' },
            body: '{}',
        });
        expect(json.status).toBe(415);
    });

    it('容量に入らない動画は、本文を読む前に 409（画像の上限を越える大きさか、動画の種類のときだけ確かめる）', async () => {
        assets.upload.mockClear();
        assets.admit.mockClear();
        const over = await fetch(url('/'), {
            method: 'POST',
            headers: { 'content-type': 'video/mp4', 'x-user': 'full' },
            body: new Uint8Array(1000),
        });
        expect(over.status).toBe(409);
        expect(over.headers.get('cache-control')).toBe('no-store');
        expect(await over.json()).toEqual({ error: '容量に入りません', code: 'quota-exceeded' });
        expect(assets.upload).not.toHaveBeenCalled();
        expect(assets.admit).toHaveBeenCalledWith('full', { bytes: 1000, video: true });

        assets.admit.mockClear();
        await fetch(url('/'), {
            method: 'POST',
            headers: { 'content-type': 'image/png', 'x-user': 'alice' },
            body: new Uint8Array(100),
        });
        expect(assets.admit).not.toHaveBeenCalled();
        // 種類を偽っても、画像の上限を越える大きさなら動画として確かめる
        await fetch(url('/'), {
            method: 'POST',
            headers: { 'content-type': 'image/png', 'x-user': 'alice' },
            body: new Uint8Array(WORLD_ASSET_MAX_BYTES + 1),
        });
        expect(assets.admit).toHaveBeenCalledWith('alice', { bytes: WORLD_ASSET_MAX_BYTES + 1, video: true });
    });

    it('上限を越える本文は 413（動画と画像の上限を伝える）。ちょうどは受け取る', async () => {
        const over = await fetch(url('/'), {
            method: 'POST',
            headers: { 'content-type': 'video/mp4', 'x-user': 'alice' },
            body: new Uint8Array(WORLD_ASSET_VIDEO_MAX_BYTES + 1),
        });
        expect(over.status).toBe(413);
        expect(await over.json()).toEqual({ error: '動画は 50 MB まで、画像は 10 MB までです', code: 'too-large' });
        const exact = await fetch(url('/'), {
            method: 'POST',
            headers: { 'content-type': 'video/mp4', 'x-user': 'alice' },
            body: new Uint8Array(WORLD_ASSET_VIDEO_MAX_BYTES),
        });
        expect(exact.status).toBe(201);
    });

    it('配信は誰でも読め、長く cache させ、文書として何も実行させない', async () => {
        const res = await fetch(url(`/${IMAGE}.webp`));
        expect(res.status).toBe(200);
        expect(res.headers.get('content-type')).toBe('image/webp');
        expect(res.headers.get('cache-control')).toContain('immutable');
        expect(res.headers.get('content-security-policy')).toContain('sandbox');
        expect(res.headers.get('x-content-type-options')).toBe('nosniff');
        expect(res.headers.get('cross-origin-resource-policy')).toBe('cross-origin');
        expect(res.headers.get('access-control-allow-origin')).toBe('*');
        expect(res.headers.get('accept-ranges')).toBe('bytes');
        expect(await bytesOf(res)).toEqual(Uint8Array.from([82, 73, 70, 70]));
        const missing = await fetch(url(`/${'c'.repeat(43)}.webp`));
        expect(missing.status).toBe(404);
        expect(missing.headers.get('cache-control')).toBe('no-store');
        expect((await fetch(url('/../../etc.webp'))).status).toBe(404);
    });

    it('動画は動画の種類で配り、直接開いたときの再生の画面が同じ URL を読めるようにする', async () => {
        const res = await fetch(url(`/${VIDEO}.mp4`));
        expect(res.status).toBe(200);
        expect(res.headers.get('content-type')).toBe('video/mp4');
        expect(res.headers.get('content-length')).toBe('1000');
        expect(res.headers.get('content-security-policy')).toContain("media-src 'self'");
        expect(res.headers.get('content-security-policy')).toContain('sandbox');
        expect(await bytesOf(res)).toEqual(stored.get(VIDEO)?.bytes);
    });

    it('拡張子と中身の形式が違う URL では配らない', async () => {
        expect((await fetch(url(`/${VIDEO}.webp`))).status).toBe(404);
        expect((await fetch(url(`/${VIDEO}.webm`))).status).toBe(404);
        expect((await fetch(url(`/${IMAGE}.mp4`))).status).toBe(404);
        expect(assets.read).not.toHaveBeenCalled();
    });

    describe('Range', () => {
        const ranged = (path: string, headers: Record<string, string>) => fetch(url(path), { headers });
        const video = stored.get(VIDEO)?.bytes ?? new Uint8Array();

        it('始まりの 2 バイト（Safari が最初に確かめる形）・途中・終わりから N バイトに 206 で答える', async () => {
            const first = await ranged(`/${VIDEO}.mp4`, { range: 'bytes=0-1' });
            expect(first.status).toBe(206);
            expect(first.headers.get('content-range')).toBe('bytes 0-1/1000');
            expect(first.headers.get('content-length')).toBe('2');
            expect(first.headers.get('accept-ranges')).toBe('bytes');
            expect(await bytesOf(first)).toEqual(video.slice(0, 2));

            const middle = await ranged(`/${VIDEO}.mp4`, { range: 'bytes=100-199' });
            expect(middle.headers.get('content-range')).toBe('bytes 100-199/1000');
            expect(await bytesOf(middle)).toEqual(video.slice(100, 200));

            const tail = await ranged(`/${VIDEO}.mp4`, { range: 'bytes=-3' });
            expect(tail.headers.get('content-range')).toBe('bytes 997-999/1000');
            expect(await bytesOf(tail)).toEqual(video.slice(997));

            const open = await ranged(`/${VIDEO}.mp4`, { range: 'bytes=990-' });
            expect(open.headers.get('content-range')).toBe('bytes 990-999/1000');
            expect(await bytesOf(open)).toEqual(video.slice(990));
        });

        it('ファイルの外は 416（全体の大きさを添え、cache させない）', async () => {
            const res = await ranged(`/${VIDEO}.mp4`, { range: 'bytes=1000-' });
            expect(res.status).toBe(416);
            expect(res.headers.get('content-range')).toBe('bytes */1000');
            expect(res.headers.get('cache-control')).toBe('no-store');
            expect(assets.read).not.toHaveBeenCalled();
        });

        it('複数の範囲・読めない範囲・ETag の違う If-Range は無視して全部を 200 で返す', async () => {
            const ignored: Array<Record<string, string>> = [
                { range: 'bytes=0-1,5-6' },
                { range: 'bytes=5-1' },
                { range: 'bytes=0-1', 'if-range': '"other"' },
                { range: 'bytes=0-1', 'if-range': 'Wed, 21 Oct 2015 07:28:00 GMT' },
            ];
            for (const headers of ignored) {
                const res = await ranged(`/${VIDEO}.mp4`, headers);
                expect(res.status).toBe(200);
                expect(res.headers.get('content-range')).toBeNull();
                expect((await bytesOf(res)).length).toBe(1000);
            }
            const same = await ranged(`/${VIDEO}.mp4`, { range: 'bytes=0-1', 'if-range': `"${VIDEO}"` });
            expect(same.status).toBe(206);
        });

        it('大きいものは決まった大きさずつ DB から読み、つないで送る（範囲が区切りをまたいでも）', async () => {
            const big = stored.get(BIG)?.bytes ?? new Uint8Array();
            const whole = await fetch(url(`/${BIG}.webm`));
            expect(Buffer.from(await bytesOf(whole)).equals(Buffer.from(big))).toBe(true);
            expect(assets.read.mock.calls.map(([, offset, length]) => [offset, length])).toEqual([
                [0, ASSET_READ_CHUNK_BYTES],
                [ASSET_READ_CHUNK_BYTES, ASSET_READ_CHUNK_BYTES],
                [2 * ASSET_READ_CHUNK_BYTES, 12_345],
            ]);

            assets.read.mockClear();
            const from = ASSET_READ_CHUNK_BYTES - 5;
            const across = await ranged(`/${BIG}.webm`, { range: `bytes=${from}-${from + 9}` });
            expect(await bytesOf(across)).toEqual(big.slice(from, from + 10));
            expect(assets.read.mock.calls.map(([, offset, length]) => [offset, length])).toEqual([[from, 10]]);
        });

        it('大きさを引いた後に消えていたら 404。送っている途中で消えたら、途中で切って全部ではないと分からせる', async () => {
            const gone = await fetch(url(`/${GONE}.webm`));
            expect(gone.status).toBe(404);
            expect(gone.headers.get('cache-control')).toBe('no-store');
            expect(gone.headers.get('etag')).not.toBe(`"${GONE}"`);

            const half = await fetch(url(`/${HALF}.webm`));
            expect(half.status).toBe(200);
            await expect(half.arrayBuffer()).rejects.toThrow();
        });

        it('中身を読むときに DB が失敗したら 503 にし、長く cache させる頭を付けない', async () => {
            for (const headers of [{}, { range: 'bytes=0-3' }]) {
                const res = await fetch(url(`/${BROKEN_DB}.mp4`), { headers });
                expect(res.status).toBe(503);
                expect(res.headers.get('cache-control')).toBe('no-store');
                expect(res.headers.get('etag')).not.toBe(`"${BROKEN_DB}"`);
                expect(res.headers.get('content-range')).toBeNull();
                expect(res.headers.get('content-type')).toContain('application/json');
            }
            // 次に読めれば、ふつうに配る（失敗を cache させていない）
            expect((await fetch(url(`/${VIDEO}.mp4`))).headers.get('cache-control')).toContain('immutable');
        });

        it('同じ ETag なら 304、HEAD は中身を読まずに大きさだけ返す', async () => {
            // fetch は If-None-Match を付けると Cache-Control: no-cache も足す（ブラウザの cache の確かめ方にそろえる）
            const cached = await fetch(url(`/${VIDEO}.mp4`), {
                headers: { 'if-none-match': `"${VIDEO}"`, 'cache-control': 'max-age=0' },
            });
            expect(cached.status).toBe(304);
            const head = await fetch(url(`/${VIDEO}.mp4`), { method: 'HEAD' });
            expect(head.status).toBe(200);
            expect(head.headers.get('content-length')).toBe('1000');
            const headRange = await fetch(url(`/${VIDEO}.mp4`), { method: 'HEAD', headers: { range: 'bytes=0-9' } });
            expect(headRange.status).toBe(206);
            expect(headRange.headers.get('content-length')).toBe('10');
            expect(assets.read).not.toHaveBeenCalled();
        });
    });

    it('消すと 204（どの形式の名前でも）。形の違う名前は 404', async () => {
        for (const name of [`${IMAGE}.webp`, `${VIDEO}.mp4`, `${BIG}.webm`]) {
            expect((await fetch(url(`/${name}`), { method: 'DELETE', headers: { 'x-user': 'alice' } })).status).toBe(
                204,
            );
        }
        expect((await fetch(url('/nope.png'), { method: 'DELETE', headers: { 'x-user': 'alice' } })).status).toBe(404);
        expect((await fetch(url(`/${IMAGE}.mov`), { method: 'DELETE', headers: { 'x-user': 'alice' } })).status).toBe(
            404,
        );
    });
});

describe('assets router の回数の制限', () => {
    const exhausted: RequestHandler = (_req, res) =>
        void res.status(429).json({ error: 'アップロードが多すぎます。少し待ってから試してください' });
    const limited = express();
    limited.use(
        '/api/v1/assets',
        createAssetsRouter({ requireAuth, uploadLimiter: exhausted, uploadSlots: pass, deleteLimiter: pass, assets }),
    );
    const limitedServer = createServer(limited);
    const limitedUrl = (path: string) =>
        `http://127.0.0.1:${(limitedServer.address() as AddressInfo).port}/api/v1/assets${path}`;
    beforeAll(() => new Promise<void>((resolve) => limitedServer.listen(0, '127.0.0.1', resolve)));
    afterAll(() => new Promise<void>((resolve) => limitedServer.close(() => resolve())));

    it('アップロードの回数を使い切っても、消すのは別に数える（容量を越えたら消してから上げ直すため）', async () => {
        const upload = await fetch(limitedUrl('/'), {
            method: 'POST',
            headers: { 'x-user': 'alice', 'content-type': 'image/png' },
            body: new Uint8Array([1]),
        });
        expect(upload.status).toBe(429);
        const removed = await fetch(limitedUrl(`/${IMAGE}.webp`), { method: 'DELETE', headers: { 'x-user': 'alice' } });
        expect(removed.status).toBe(204);
    });
});
