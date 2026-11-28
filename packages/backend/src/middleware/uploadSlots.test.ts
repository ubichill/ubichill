import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createUploadSlots } from './uploadSlots';

/** 本文を読まずに、release されるまで応答を返さない */
const held: Array<() => void> = [];
const app = express();
app.post('/', createUploadSlots({ largeAbove: 10, small: 2, large: 1 }), (_req, res) => {
    held.push(() => res.status(201).end());
});
const server = createServer(app);
const url = () => `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;

beforeAll(() => new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve)));
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

const post = (size: number, signal?: AbortSignal) =>
    fetch(url(), { method: 'POST', body: new Uint8Array(size), signal }).then(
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
    it('小さいもの・大きいものを別に数え、空きが無ければ待たせずに 503。返し終えたら次を受ける', async () => {
        const small = [post(10), post(10)];
        const large = post(11);
        await waitHeld(3);
        // ちょうど largeAbove は小さい側
        expect(await post(10)).toBe(503);
        expect(await post(5000)).toBe(503);
        releaseAll();
        expect(await Promise.all([...small, large])).toEqual([201, 201, 201]);

        const next = post(11);
        await waitHeld(1);
        releaseAll();
        expect(await next).toBe(201);
    });

    it('送る側が途中でやめても枠を返す', async () => {
        const abort = new AbortController();
        const first = post(20, abort.signal);
        await waitHeld(1);
        abort.abort();
        expect(await first).toBe('aborted');
        held.splice(0);
        const deadline = Date.now() + 2000;
        const retry = async (): Promise<number | 'aborted'> => {
            const pending = post(20);
            await new Promise((r) => setTimeout(r, 20));
            if (held.length > 0) {
                releaseAll();
                return pending;
            }
            const status = await pending;
            if (status === 503 && Date.now() < deadline) return retry();
            return status;
        };
        expect(await retry()).toBe(201);
    });
});
