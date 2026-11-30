import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createFeedsRouter } from './feeds';

const read = vi.fn();
const app = express();
app.use('/api/v1/feeds', createFeedsRouter({ feeds: { read } }));
const server = createServer(app);
const base = { url: '' };

beforeAll(async () => {
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    base.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

describe('GET /api/v1/feeds/:name', () => {
    it('フィードを返し、少しの間 cache させる。件数はそのまま渡す（収めるのはサービス）', async () => {
        read.mockResolvedValueOnce([{ id: 'a' }]);
        const res = await fetch(`${base.url}/api/v1/feeds/instances.lively?limit=3`);
        expect(res.status).toBe(200);
        expect(res.headers.get('cache-control')).toBe('public, max-age=10');
        expect(await res.json()).toEqual({ items: [{ id: 'a' }] });
        expect(read).toHaveBeenLastCalledWith('instances.lively', 3);
    });

    it('件数を書かなければ undefined、数でなければ NaN を渡す', async () => {
        read.mockResolvedValue([]);
        await fetch(`${base.url}/api/v1/feeds/instances.lively`);
        expect(read).toHaveBeenLastCalledWith('instances.lively', undefined);
        await fetch(`${base.url}/api/v1/feeds/instances.lively?limit=abc`);
        expect(read.mock.lastCall?.[1]).toBeNaN();
    });

    it('知らないフィードは 404', async () => {
        const res = await fetch(`${base.url}/api/v1/feeds/instances.friends`);
        expect(res.status).toBe(404);
    });

    it('作れなければ 503 で、cache させない', async () => {
        read.mockRejectedValueOnce(new Error('db down'));
        const res = await fetch(`${base.url}/api/v1/feeds/instances.lively`);
        expect(res.status).toBe(503);
        expect(res.headers.get('cache-control')).toBe('no-store');
    });
});
