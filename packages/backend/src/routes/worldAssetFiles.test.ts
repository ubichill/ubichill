import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { assetVersionOf } from '@ubichill/shared';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
    createWorldAssetFiles,
    fileIntegrity,
    regularFileStat,
    type WorldAssetHost,
} from '../services/worlds/worldAssetFiles';
import { createWorldAssetFilesRouter } from './worldAssetFiles';

const FRONT = 'http://front.example';
const dir = mkdtempSync(path.join(tmpdir(), 'world-assets-'));
const assetsDir = path.join(dir, 'home.assets');
const integrityOf = (bytes: Uint8Array | string) => `sha256-${createHash('sha256').update(bytes).digest('base64')}`;

const svg = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>';
const clip = Uint8Array.from({ length: 1000 }, (_, n) => (n * 7) % 251);
const DRIVE_HASH = 'd'.repeat(43);

const reports: string[] = [];
const service = createWorldAssetFiles({
    locate: async (handle, name): Promise<WorldAssetHost | undefined> => {
        if (handle !== 'alice') return undefined;
        if (name === 'home') {
            return {
                kind: 'repository',
                assetsDir,
                definition: {
                    spec: {
                        assets: {
                            'deco/lantern.svg': integrityOf(svg),
                            'clip.mp4': integrityOf(clip),
                            'broken.png': integrityOf('別の中身'),
                        },
                    },
                },
            };
        }
        if (name === 'made') {
            return {
                kind: 'hosted',
                worldId: 'w-made',
                definition: { spec: { assets: { [`${DRIVE_HASH}.webp`]: `sha256-${DRIVE_HASH}=` } } },
            };
        }
        return undefined;
    },
    retainedDefinitions: async () => [],
    stat: regularFileStat,
    digest: fileIntegrity,
    report: (message) => reports.push(message),
    now: Date.now,
});

const app = express();
// 本物の backend と同じく helmet（CORP の既定は same-origin）と、フロント向けの cors() を前に置く
app.use(helmet());
app.use(cors({ origin: [FRONT], credentials: true }));
const authors = express.Router();
authors.use(
    createWorldAssetFilesRouter({
        files: {
            // 確かめた後に消えたファイル
            find: async (handle, name, assetPath, version) =>
                name === 'vanished'
                    ? { kind: 'file', root: assetsDir, path: 'gone.png', contentType: 'image/png', integrity: 'x' }
                    : service.find(handle, name, assetPath, version),
        },
    }),
);
// authors.ts の `<name>.yaml` などの 1 段の route（素材の route と取り合わないこと）
authors.get('/:handle/worlds/:file', (req, res) => {
    res.json({ file: req.params.file });
});
app.use('/api/v1/authors', authors);

const server = createServer(app);
const url = (p: string) => `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/authors${p}`;
/** URL の正規化（`%2e%2e` を `..` として畳む）をせずに、パスをそのまま送る */
const rawStatus = (p: string) =>
    new Promise<number>((resolve, reject) => {
        const port = (server.address() as AddressInfo).port;
        const req = request({ host: '127.0.0.1', port, path: `/api/v1/authors${p}` }, (res) => {
            res.resume();
            resolve(res.statusCode ?? 0);
        });
        req.on('error', reject);
        req.end();
    });
const noIntegrityEtag = (res: Response) => expect(res.headers.get('etag') ?? '').not.toContain('sha256-');

beforeAll(async () => {
    mkdirSync(path.join(assetsDir, 'deco'), { recursive: true });
    writeFileSync(path.join(assetsDir, 'deco/lantern.svg'), svg);
    writeFileSync(path.join(assetsDir, 'clip.mp4'), clip);
    writeFileSync(path.join(assetsDir, 'broken.png'), 'いまの中身');
    writeFileSync(path.join(assetsDir, 'undeclared.png'), 'png');
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
});
afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => {
    reports.length = 0;
});

describe('ワールドに含めた素材の route（リポジトリのワールド）', () => {
    it('SVG は確かめたハッシュの ETag・毎回確かめる cache で配り、スクリプトは動かさず、ほかのオリジンからも読める', async () => {
        const res = await fetch(url('/alice/worlds/home.assets/deco/lantern.svg'));
        expect(res.status).toBe(200);
        expect(res.headers.get('content-type')).toBe('image/svg+xml');
        expect(res.headers.get('content-security-policy')).toBe(
            "default-src 'none'; style-src 'unsafe-inline'; sandbox",
        );
        expect(res.headers.get('x-content-type-options')).toBe('nosniff');
        expect(res.headers.get('access-control-allow-origin')).toBe('*');
        expect(res.headers.get('cross-origin-resource-policy')).toBe('cross-origin');
        expect(res.headers.get('cache-control')).toBe('no-cache');
        expect(res.headers.get('etag')).toBe(`"${integrityOf(svg)}"`);
        expect(res.headers.get('last-modified')).toBeNull();
        expect(await res.text()).toBe(svg);
    });

    it('ETag が同じなら 304、違えば中身を返す', async () => {
        // fetch が条件付きの要求に付ける Cache-Control: no-cache を付けさせない
        const fresh = await fetch(url('/alice/worlds/home.assets/deco/lantern.svg'), {
            headers: { 'if-none-match': `"${integrityOf(svg)}"`, 'cache-control': 'max-age=0' },
        });
        expect(fresh.status).toBe(304);
        const stale = await fetch(url('/alice/worlds/home.assets/deco/lantern.svg'), {
            headers: { 'if-none-match': `"${integrityOf('前の中身')}"`, 'cache-control': 'max-age=0' },
        });
        expect(stale.status).toBe(200);
    });

    it('動画は Range に答える。範囲の外は 416、If-Range が今の ETag でなければ全部を返す', async () => {
        const part = await fetch(url('/alice/worlds/home.assets/clip.mp4'), { headers: { range: 'bytes=10-19' } });
        expect(part.status).toBe(206);
        expect(part.headers.get('content-type')).toBe('video/mp4');
        expect(part.headers.get('content-range')).toBe('bytes 10-19/1000');
        expect(part.headers.get('content-security-policy')).toContain("media-src 'self'");
        expect(new Uint8Array(await part.arrayBuffer())).toEqual(clip.slice(10, 20));

        const outside = await fetch(url('/alice/worlds/home.assets/clip.mp4'), { headers: { range: 'bytes=5000-' } });
        expect(outside.status).toBe(416);
        expect(outside.headers.get('content-range')).toBe('bytes */1000');
        noIntegrityEtag(outside);
        expect(outside.headers.get('cache-control')).toBe('no-store');

        const changed = await fetch(url('/alice/worlds/home.assets/clip.mp4'), {
            headers: { range: 'bytes=10-19', 'if-range': `"${integrityOf('前の中身')}"` },
        });
        expect(changed.status).toBe(200);
        expect((await changed.arrayBuffer()).byteLength).toBe(1000);
    });

    it('HEAD は大きさだけを返す', async () => {
        const res = await fetch(url('/alice/worlds/home.assets/clip.mp4'), { method: 'HEAD' });
        expect(res.status).toBe(200);
        expect(res.headers.get('content-length')).toBe('1000');
        expect(res.headers.get('etag')).toBe(`"${integrityOf(clip)}"`);
        expect((await res.arrayBuffer()).byteLength).toBe(0);
    });

    it('中身が定義と合わないファイルは 404 にしてログに出す。定義に無いファイルは置いてあっても 404', async () => {
        const broken = await fetch(url('/alice/worlds/home.assets/broken.png'));
        expect(broken.status).toBe(404);
        expect(broken.headers.get('cache-control')).toBe('no-store');
        noIntegrityEtag(broken);
        expect(reports).toHaveLength(1);
        expect(reports[0]).toContain('broken.png');
        expect((await fetch(url('/alice/worlds/home.assets/undeclared.png'))).status).toBe(404);
        expect((await fetch(url('/bob/worlds/home.assets/deco/lantern.svg'))).status).toBe(404);
    });

    it('確かめた後に消えたファイルは 404（ハッシュの ETag を付けない）', async () => {
        const res = await fetch(url('/alice/worlds/vanished.assets/gone.png'));
        expect(res.status).toBe(404);
        noIntegrityEtag(res);
        expect(res.headers.get('cache-control')).toBe('no-store');
    });

    it('区切りを %2F で 1 段に入れた URL・置き場所の外を指す URL は 404', async () => {
        for (const p of [
            '/alice/worlds/home.assets/deco%2Flantern.svg',
            '/alice/worlds/home.assets/..%2Fhome.yaml',
            '/alice/worlds/home.assets/deco/%2e%2e/clip.mp4',
            '/alice/worlds/home.assets/deco//lantern.svg',
        ]) {
            expect(await rawStatus(p), p).toBe(404);
        }
    });

    it('このサーバーのフロント（cors() が許可した origin）には、cookie 付きの許可をそのまま返す', async () => {
        const res = await fetch(url('/alice/worlds/home.assets/deco/lantern.svg'), { headers: { origin: FRONT } });
        expect(res.headers.get('access-control-allow-origin')).toBe(FRONT);
        expect(res.headers.get('access-control-allow-credentials')).toBe('true');
    });

    it('?v= が今の中身の印なら配り、違えば 404（CDN に古い中身を新しい URL で cache させない）', async () => {
        const v = assetVersionOf(integrityOf(svg)) as string;
        const ok = await fetch(url(`/alice/worlds/home.assets/deco/lantern.svg?v=${v}`));
        expect(ok.status).toBe(200);
        expect(await ok.text()).toBe(svg);
        for (const query of ['?v=AAAAAAAAAAAAAAAA', `?v=${v}&v=${v}`, '?v=']) {
            const stale = await fetch(url(`/alice/worlds/home.assets/deco/lantern.svg${query}`));
            expect(stale.status, query).toBe(404);
            expect(stale.headers.get('cache-control')).toBe('no-store');
            noIntegrityEtag(stale);
        }
    });

    it('`<name>.yaml` などの 1 段のファイルは今までの route が受け取る', async () => {
        const res = await fetch(url('/alice/worlds/home.yaml'));
        expect(await res.json()).toEqual({ file: 'home.yaml' });
    });
});

describe('ワールドに含めた素材の route（DB のワールド）', () => {
    it('ドライブの素材へ、この origin の中のパスで 302 する。回す応答もほかのオリジンから辿れる', async () => {
        const res = await fetch(url(`/alice/worlds/made.assets/${DRIVE_HASH}.webp`), { redirect: 'manual' });
        expect(res.status).toBe(302);
        expect(res.headers.get('location')).toBe(`/api/v1/assets/${DRIVE_HASH}.webp`);
        expect(res.headers.get('access-control-allow-origin')).toBe('*');
        expect(res.headers.get('cross-origin-resource-policy')).toBe('cross-origin');
        expect(res.headers.get('cache-control')).toBe('public, max-age=300');
        const head = await fetch(url(`/alice/worlds/made.assets/${DRIVE_HASH}.webp`), {
            method: 'HEAD',
            redirect: 'manual',
        });
        expect(head.status).toBe(302);
    });

    it('?v= がファイル名のハッシュの印でなければ回さない', async () => {
        const ok = await fetch(url(`/alice/worlds/made.assets/${DRIVE_HASH}.webp?v=${DRIVE_HASH.slice(0, 16)}`), {
            redirect: 'manual',
        });
        expect(ok.status).toBe(302);
        const stale = await fetch(url(`/alice/worlds/made.assets/${DRIVE_HASH}.webp?v=${'e'.repeat(16)}`), {
            redirect: 'manual',
        });
        expect(stale.status).toBe(404);
        expect(stale.headers.get('cache-control')).toBe('no-store');
        expect(stale.headers.get('location')).toBeNull();
    });

    it('定義に無いドライブの素材は回さない', async () => {
        const res = await fetch(url(`/alice/worlds/made.assets/${'e'.repeat(43)}.webp`), { redirect: 'manual' });
        expect(res.status).toBe(404);
    });
});
