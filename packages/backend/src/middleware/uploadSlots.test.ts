import { createServer, request } from 'node:http';
import type { AddressInfo } from 'node:net';
import express, { type RequestHandler } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createUploadSlots, type UploadSlotOptions } from './uploadSlots';

/** `x-user` でログインの扱い */
const asUser: RequestHandler = (req, _res, next) => {
    const id = req.get('x-user');
    if (id) (req as unknown as { user: { id: string } }).user = { id };
    next();
};

const OPTIONS: UploadSlotOptions = {
    largeAbove: 10,
    small: 2,
    large: 2,
    perUser: 2,
    perUserLarge: 1,
    // 本文を受け取るのに 1 秒 + 大きさ ÷ 1 MB/秒（テストの小さい本文はすぐ届く）
    minBytesPerSecond: 1024 * 1024,
    graceMs: 1000,
    maxBytes: 1024,
};

/** 本文を読み終えてから、release されるまで応答を返さない */
const held: Array<() => void> = [];
const app = express();
app.post('/', asUser, createUploadSlots(OPTIONS), express.raw({ type: '*/*', limit: 1024 * 1024 }), (_req, res) => {
    held.push(() => res.status(201).end());
});
const server = createServer(app);
const url = () => `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;

beforeAll(() => new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve)));
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

const post = (size: number, user = 'alice', signal?: AbortSignal) =>
    fetch(url(), {
        method: 'POST',
        headers: { 'x-user': user, 'content-type': 'application/octet-stream' },
        body: new Uint8Array(size),
        signal,
    }).then(
        (res) => res.status,
        () => 'aborted' as const,
    );
const waitHeld = async (n: number) => {
    const deadline = Date.now() + 2000;
    while (held.length < n) {
        if (Date.now() > deadline) throw new Error(`${n} 件そろわない`);
        await new Promise((r) => setTimeout(r, 5));
    }
};
const releaseAll = () => {
    for (const release of held.splice(0)) release();
};

describe('createUploadSlots', () => {
    it('backend 全体で小さいもの・大きいものを別に数え、空きが無ければ待たせずに 503。返し終えたら次を受ける', async () => {
        const small = [post(10, 'a'), post(10, 'b')];
        const large = [post(11, 'c'), post(5000, 'd')];
        await waitHeld(4);
        // ちょうど largeAbove は小さい側
        expect(await post(10, 'e')).toBe(503);
        expect(await post(11, 'e')).toBe(503);
        releaseAll();
        expect(await Promise.all([...small, ...large])).toEqual([201, 201, 201, 201]);

        const next = post(11, 'e');
        await waitHeld(1);
        releaseAll();
        expect(await next).toBe(201);
    });

    it('1 人が送れるのは同時に 2 つ・大きいものは 1 つまで（429）。ほかの人はその間も送れる', async () => {
        const first = post(11, 'alice');
        await waitHeld(1);
        expect(await post(11, 'alice')).toBe(429);
        const second = post(5, 'alice');
        await waitHeld(2);
        expect(await post(5, 'alice')).toBe(429);
        const other = post(11, 'bob');
        await waitHeld(3);
        releaseAll();
        expect(await Promise.all([first, second, other])).toEqual([201, 201, 201]);
        // 終わったら、また送れる
        const again = post(11, 'alice');
        await waitHeld(1);
        releaseAll();
        expect(await again).toBe(201);
    });

    it('ログインしていなければ 401', async () => {
        const res = await fetch(url(), { method: 'POST', body: new Uint8Array(1) });
        expect(res.status).toBe(401);
    });

    it('本文をゆっくり送り続けると、大きさに見合う時間で 408 にして切り、枠を返す', async () => {
        // 1000 バイトと言って、10 バイトだけ送って止まる
        const slow = await new Promise<{ status: number; body: string }>((resolve, reject) => {
            const req = request(url(), {
                method: 'POST',
                headers: { 'x-user': 'carol', 'content-type': 'application/octet-stream', 'content-length': '1000' },
            });
            req.on('response', (response) => {
                const parts: Buffer[] = [];
                response.on('data', (part: Buffer) => parts.push(part));
                response.on('end', () =>
                    resolve({ status: response.statusCode ?? 0, body: Buffer.concat(parts).toString() }),
                );
            });
            req.on('error', reject);
            req.write(new Uint8Array(10));
        });
        expect(slow.status).toBe(408);
        expect(JSON.parse(slow.body)).toMatchObject({ code: 'timeout' });
        // carol の枠も、全体の枠も戻っている
        const again = [post(11, 'carol'), post(11, 'dave')];
        await waitHeld(2);
        releaseAll();
        expect(await Promise.all(again)).toEqual([201, 201]);
    });

    it('送る側が途中でやめても枠を返す', async () => {
        const abort = new AbortController();
        const first = post(20, 'erin', abort.signal);
        await waitHeld(1);
        abort.abort();
        expect(await first).toBe('aborted');
        held.splice(0);
        const deadline = Date.now() + 2000;
        const retry = async (): Promise<number | 'aborted'> => {
            const pending = post(20, 'erin');
            await new Promise((r) => setTimeout(r, 20));
            if (held.length > 0) {
                releaseAll();
                return pending;
            }
            const status = await pending;
            if ((status === 503 || status === 429) && Date.now() < deadline) return retry();
            return status;
        };
        expect(await retry()).toBe(201);
    });
});
