import { describe, expect, it, vi } from 'vitest';
import { createJobGate, type JobGate, JobGateFullError } from '../../utils/jobGate';
import type { ProcessImageResult } from '../profiles/images/processImage';
import { processVideo } from './video/processVideo';
import { box, concat, contains, ftyp, sampleMp4, sampleWebm, trak } from './video/videoFixtures';
import { createWorldAssets, type WorldAssetBlob, type WorldAssetDeps } from './worldAssets';

const HASH = 'a'.repeat(43);
const MB = 1024 * 1024;

function setup(
    options: {
        processImage?: WorldAssetDeps['processImage'];
        processVideo?: WorldAssetDeps['processVideo'];
        videoGate?: Pick<JobGate, 'run'>;
        quota?: { bytes: number };
    } = {},
) {
    const quota = options.quota ?? { bytes: 200 * MB };
    const rows = new Map<string, WorldAssetBlob & { ownerId: string; createdAt: Date }>();
    const key = (ownerId: string, hash: string) => `${ownerId}:${hash}`;
    const processImage = vi.fn(options.processImage ?? (async () => processed(HASH)));
    const service = createWorldAssets({
        repository: {
            add: async (ownerId, asset, quotaBytes) => {
                if (rows.has(key(ownerId, asset.hash))) return { status: 'exists' };
                const usedBytes = [...rows.values()]
                    .filter((row) => row.ownerId === ownerId)
                    .reduce((sum, row) => sum + row.bytes.byteLength, 0);
                if (usedBytes + asset.bytes.byteLength > quotaBytes) return { status: 'over-quota', usedBytes };
                rows.set(key(ownerId, asset.hash), { ...asset, ownerId, createdAt: new Date('2026-11-21T00:00:00Z') });
                return { status: 'added' };
            },
            find: async (ownerId, hash) => {
                const row = rows.get(key(ownerId, hash));
                return row && { ...row, byteSize: row.bytes.byteLength };
            },
            head: async (hash) => {
                const row = [...rows.values()].find((r) => r.hash === hash);
                return row && { hash, contentType: row.contentType, byteSize: row.bytes.byteLength };
            },
            read: async (hash, offset, length) =>
                [...rows.values()].find((r) => r.hash === hash)?.bytes.slice(offset, offset + length),
            remove: async (ownerId, hash) => rows.delete(key(ownerId, hash)),
            usageOf: async (ownerId) => ({
                bytes: [...rows.values()]
                    .filter((row) => row.ownerId === ownerId)
                    .reduce((sum, row) => sum + row.bytes.byteLength, 0),
            }),
        },
        processImage,
        processVideo: options.processVideo ?? ((input, sniff) => processVideo(input, sniff, { maxBytes: 50 * MB })),
        videoGate: options.videoGate ?? createJobGate({ concurrency: 1, maxWaiting: 4 }),
        // 管理者がいつ変えても、次のアップロードから効く
        quotaBytes: async () => quota.bytes,
        publicBaseUrl: 'https://ubi.example',
    });
    return { service, rows, processImage };
}

const processed = (hash: string, size = 100, animated = false): ProcessImageResult => ({
    ok: true,
    image: { hash, contentType: 'image/webp', bytes: new Uint8Array(size), width: 800, height: 600, animated },
});

describe('createWorldAssets', () => {
    it('作り直した画像を置き、ハッシュ入りの URL を返す。長い辺を縮める指定で作り直す', async () => {
        const { service, rows, processImage } = setup();
        const outcome = await service.upload('alice', new Uint8Array([1, 2, 3]));
        expect(outcome).toEqual({
            ok: true,
            value: {
                hash: HASH,
                url: `https://ubi.example/api/v1/assets/${HASH}.webp`,
                contentType: 'image/webp',
                animated: false,
                width: 800,
                height: 600,
                bytes: 100,
                createdAt: '2026-11-21T00:00:00.000Z',
            },
        });
        expect(processImage.mock.calls.map(([, target]) => target)).toEqual([
            { width: 2048, height: 2048, fit: 'inside' },
        ]);
        // 同じ画像を上げ直しても増えない
        await service.upload('alice', new Uint8Array([1, 2, 3]));
        expect(rows.size).toBe(1);
    });

    it('動く画像は動く画像として置く（URL は同じ .webp）', async () => {
        const { service } = setup({ processImage: async () => processed(HASH, 100, true) });
        expect(await service.upload('alice', new Uint8Array([1]))).toMatchObject({
            ok: true,
            value: { animated: true, contentType: 'image/webp', url: `https://ubi.example/api/v1/assets/${HASH}.webp` },
        });
    });

    it('MP4・WebM は中身の先頭で見分け、作り直さずにメタデータだけを消して置く', async () => {
        const { service, rows, processImage } = setup();
        const mp4 = await service.upload('alice', sampleMp4().bytes);
        const webm = await service.upload('alice', sampleWebm());
        if (!mp4.ok || !webm.ok) throw new Error('置けなかった');
        expect(mp4.value).toMatchObject({ contentType: 'video/mp4', animated: false, width: 1920, height: 1080 });
        expect(mp4.value.url).toBe(`https://ubi.example/api/v1/assets/${mp4.value.hash}.mp4`);
        expect(webm.value).toMatchObject({ contentType: 'video/webm', width: 640, height: 360 });
        expect(webm.value.url).toMatch(/\.webm$/);
        expect(processImage).not.toHaveBeenCalled();
        for (const row of rows.values()) expect(contains(row.bytes, '+35.6895')).toBe(false);
    });

    it('動画として受け付けられないものは理由を返す（MOV・壊れた MP4・大きすぎる動画）', async () => {
        const { service } = setup({ processVideo: (input, sniff) => processVideo(input, sniff, { maxBytes: 4096 }) });
        const moov = box('moov', trak({ handler: 'vide', width: 8, height: 8 }));
        expect(await service.upload('alice', concat(ftyp('qt  ', ['qt  ']), moov))).toMatchObject({
            ok: false,
            status: 415,
            code: 'unsupported',
            error: expect.stringContaining('MOV'),
        });
        expect(await service.upload('alice', concat(ftyp('isom', []), box('moov').subarray(0, 6)))).toMatchObject({
            ok: false,
            status: 400,
            code: 'undecodable',
        });
        expect(
            await service.upload('alice', concat(ftyp('isom', []), moov, box('mdat', new Uint8Array(5000)))),
        ).toEqual({ ok: false, status: 413, code: 'too-large', error: '動画は 4 KB までです' });
    });

    it('画像として受け付けられないものは、動画も選べると伝える', async () => {
        const unsupported = setup({
            processImage: async () => ({ ok: false, code: 'unsupported', message: '形式が違います' }),
        });
        expect(await unsupported.service.upload('alice', new Uint8Array([1]))).toEqual({
            ok: false,
            status: 415,
            code: 'unsupported',
            error: 'JPEG・PNG・WebP・GIF・AVIF の画像か、MP4・WebM の動画を選んでください',
        });
        const frames = setup({
            processImage: async () => ({ ok: false, code: 'too-many-frames', message: 'コマは 300 までです' }),
        });
        expect(await frames.service.upload('alice', new Uint8Array([1]))).toEqual({
            ok: false,
            status: 400,
            code: 'too-many-frames',
            error: 'コマは 300 までです',
        });
    });

    it('動画は 1 本ずつ検査して DB に書く（DB に書き終えるまで次の動画は検査しない）。待ちが溢れたら 503、画像はその間も通る', async () => {
        const events: string[] = [];
        const stored = { release: () => {} };
        const blocked = new Promise<void>((resolve) => {
            stored.release = resolve;
        });
        const gate = createJobGate({ concurrency: 1, maxWaiting: 1 });
        const { service } = setup({
            processVideo: (input, sniff) => {
                events.push(`scan:${input.length}`);
                return processVideo(input, sniff, { maxBytes: 50 * MB });
            },
            // 1 本目は DB に書いた後で止めておく
            videoGate: {
                run: (job) =>
                    gate.run(async () => {
                        const result = await job();
                        events.push('stored');
                        await blocked;
                        return result;
                    }),
            },
        });
        const first = sampleMp4().bytes;
        const second = sampleWebm();
        const uploads = [service.upload('alice', first), service.upload('alice', second)];
        await new Promise((r) => setTimeout(r, 10));
        expect(await service.upload('alice', sampleWebm({ title: 'third' }))).toMatchObject({
            ok: false,
            status: 503,
            code: 'busy',
        });
        expect(await service.upload('alice', new Uint8Array([1]))).toMatchObject({ ok: true });
        expect(events).toEqual([`scan:${first.length}`, 'stored']);
        stored.release();
        expect((await Promise.all(uploads)).map((outcome) => outcome.ok)).toEqual([true, true]);
        expect(events).toEqual([`scan:${first.length}`, 'stored', `scan:${second.length}`, 'stored']);
    });

    it('本文を読む前の容量の確かめ: 動画は送ると言っている大きさで数え、入らなければ 409。画像は数えない', async () => {
        const quota = { bytes: 10 * MB };
        const { service } = setup({ processImage: async () => processed(HASH, 4 * MB), quota });
        expect((await service.upload('alice', new Uint8Array([1]))).ok).toBe(true);
        expect(await service.admit('alice', { bytes: 6 * MB, video: true })).toEqual({ ok: true, value: null });
        expect(await service.admit('alice', { bytes: 6 * MB + 1, video: true })).toMatchObject({
            ok: false,
            status: 409,
            code: 'quota-exceeded',
        });
        expect(await service.admit('alice', { bytes: 50 * MB, video: false })).toEqual({ ok: true, value: null });
        expect(await service.admit('bob', { bytes: 10 * MB, video: true })).toEqual({ ok: true, value: null });
    });

    it('混んでいれば 503', async () => {
        const busy = setup({
            processImage: async () => {
                throw new JobGateFullError();
            },
        });
        expect(await busy.service.upload('alice', new Uint8Array([1]))).toMatchObject({ status: 503, code: 'busy' });
    });

    it('合計が容量を越えるなら 409 で、容量・今の合計・このファイルの大きさを伝える。数は数えない', async () => {
        const quota = { bytes: 3 * MB };
        const counter = { n: 0 };
        const full = setup({ processImage: async () => processed(String(counter.n++).padStart(43, 'x'), MB), quota });
        for (const _ of Array.from({ length: 3 })) {
            expect((await full.service.upload('alice', new Uint8Array([1]))).ok).toBe(true);
        }
        expect(await full.service.upload('alice', new Uint8Array([1]))).toEqual({
            ok: false,
            status: 409,
            code: 'quota-exceeded',
            error: 'ファイルは 1 人 3 MB まで置けます。今 3 MB 使っていて、このファイル（1 MB）は入りません。設定の「ストレージ」で使っていないファイルを消してから試してください',
        });
        // ほかの人の分は別に数える
        expect((await full.service.upload('bob', new Uint8Array([1]))).ok).toBe(true);
        // 管理者が容量を上げれば、次から置ける
        quota.bytes = 1024 * MB;
        expect((await full.service.upload('alice', new Uint8Array([1]))).ok).toBe(true);

        // 小さい画像なら 200 枚を越えても置ける
        const tiny = setup({ processImage: async () => processed(String(counter.n++).padStart(43, 'y'), 1) });
        for (const _ of Array.from({ length: 201 })) {
            expect((await tiny.service.upload('alice', new Uint8Array([1]))).ok).toBe(true);
        }
    });

    it('画像と動画で容量を分けない（画像で埋まっていれば動画も置けない）', async () => {
        const video = sampleWebm();
        const quota = { bytes: MB };
        const { service } = setup({ processImage: async () => processed(HASH, MB - video.length + 1), quota });
        expect((await service.upload('alice', new Uint8Array([1]))).ok).toBe(true);
        expect(await service.upload('alice', video)).toMatchObject({ ok: false, status: 409, code: 'quota-exceeded' });
        quota.bytes = MB + 1;
        expect(await service.upload('alice', video)).toMatchObject({ ok: true });
    });

    it('容量を下げて今の合計が越えていても、置いてある画像はそのまま。同じ画像の上げ直しは数えない', async () => {
        const quota = { bytes: 10 * MB };
        const { service, rows } = setup({ processImage: async () => processed(HASH, 2 * MB), quota });
        expect((await service.upload('alice', new Uint8Array([1]))).ok).toBe(true);
        quota.bytes = MB;
        expect(rows.size).toBe(1);
        expect((await service.upload('alice', new Uint8Array([1]))).ok).toBe(true);
    });

    it('消せるのは自分が上げたものだけ。配るときは形式と大きさ・中身の一部を引ける', async () => {
        const { service } = setup();
        const uploaded = await service.upload('alice', sampleWebm());
        if (!uploaded.ok) throw new Error('置けなかった');
        const { hash } = uploaded.value;
        expect(await service.head(hash)).toEqual({ hash, contentType: 'video/webm', byteSize: uploaded.value.bytes });
        expect(await service.read(hash, 0, 4)).toEqual(Uint8Array.from([0x1a, 0x45, 0xdf, 0xa3]));
        expect(await service.remove('bob', hash)).toMatchObject({ ok: false, status: 404 });
        expect(await service.remove('alice', hash)).toEqual({ ok: true, value: null });
        expect(await service.head(hash)).toBeUndefined();
    });
});
