import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import {
    formatBytes,
    WORLD_ASSET_MAX_BYTES,
    WORLD_ASSET_VIDEO_MAX_BYTES,
    worldAssetFileOf,
    worldAssetHashOf,
} from '@ubichill/shared';
import { type RequestHandler, Router } from 'express';
import type { WorldAssetService } from '../../services/worldAssets/worldAssets';
import { type ByteRange, chunkOffsets, parseByteRange } from '../byteRange';
import { imageBodyErrors, readMediaBody, sendImageNotFound, setMediaHeaders } from '../imageHttp';

export interface AssetsRouterDeps {
    requireAuth: RequestHandler;
    /** アップロード（作り直しが重いので絞る） */
    uploadLimiter: RequestHandler;
    /** 同時に受け取る数（本文を読む前。動画はメモリを多く使う） */
    uploadSlots: RequestHandler;
    /** 消す（アップロードとは別に数える） */
    deleteLimiter: RequestHandler;
    assets: Pick<WorldAssetService, 'upload' | 'admit' | 'remove' | 'head' | 'read'>;
}

/** 1 回に DB から読む大きさ（動画全体をメモリに載せない） */
export const ASSET_READ_CHUNK_BYTES = 1024 * 1024;

/**
 * ワールドの素材（`/api/v1/assets`）。
 * - `POST /`: 画像・動画（本文はバイト列。形式は中身で決める）を置く。応答は置いた素材（201）
 * - `DELETE /:hash.<webp|mp4|webm>`: 自分が上げた素材を消す（一覧は `GET /api/v1/users/me/storage`）
 * - `GET /:hash.<webp|mp4|webm>`: 配信（ハッシュ入りの URL なので長く cache させる。ログインしなくても読める）。Range に答える
 */
export function createAssetsRouter(deps: AssetsRouterDeps): Router {
    const router = Router();

    /**
     * 本文を読む前に、送ると言っている大きさで容量に入らない動画を断る（50 MB を受け取ってから断らない）。
     * 画像の上限を越える大きさは動画しかない。Content-Type はここでだけ目安に使う（偽っても、本人が先に断られるだけ）
     */
    const admit: RequestHandler = async (req, res, next) => {
        if (!req.user) return void res.status(401).json({ error: 'Unauthorized' });
        const declared = Number(req.get('content-length') ?? Number.NaN);
        const video = (req.get('content-type') ?? '').startsWith('video/') || declared > WORLD_ASSET_MAX_BYTES;
        if (!Number.isFinite(declared) || !video) return next();
        const outcome = await deps.assets.admit(req.user.id, { bytes: declared, video });
        if (outcome.ok) return next();
        res.status(outcome.status).set('Cache-Control', 'no-store').json({ error: outcome.error, code: outcome.code });
    };

    router.post(
        '/',
        deps.requireAuth,
        deps.uploadLimiter,
        admit,
        deps.uploadSlots,
        readMediaBody(WORLD_ASSET_VIDEO_MAX_BYTES),
        async (req, res) => {
            // 本文を受け取る時間を越えて、もう 408 を返した
            if (res.headersSent) return;
            if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
            if (!Buffer.isBuffer(req.body)) {
                return res.status(415).json({ error: '画像か動画を送ってください', code: 'unsupported' });
            }
            const body = req.body;
            const outcome = await deps.assets.upload(
                req.user.id,
                new Uint8Array(body.buffer, body.byteOffset, body.byteLength),
            );
            res.set('Cache-Control', 'no-store');
            if (!outcome.ok) return res.status(outcome.status).json({ error: outcome.error, code: outcome.code });
            return res.status(201).json(outcome.value);
        },
    );

    router.delete('/:file', deps.requireAuth, deps.deleteLimiter, async (req, res) => {
        if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
        const hash = worldAssetHashOf(String(req.params.file));
        if (!hash) return res.status(404).json({ error: 'ファイルが見つかりません', code: 'not-found' });
        const outcome = await deps.assets.remove(req.user.id, hash);
        res.set('Cache-Control', 'no-store');
        if (!outcome.ok) return res.status(outcome.status).json({ error: outcome.error, code: outcome.code });
        return res.status(204).send();
    });

    router.get('/:file', async (req, res) => {
        const file = worldAssetFileOf(String(req.params.file));
        const head = file ? await deps.assets.head(file.hash) : undefined;
        // 拡張子と中身の形式が違う URL では配らない（同じ中身に URL を 2 つ作らない）
        if (!file || !head || head.contentType !== file.contentType) return sendImageNotFound(res);
        // ほかのサーバーのエディタがサムネイルを撮るとき（画像を読み直して描く）にも読めるようにする。
        // このサーバーのフロントには cors() が付けた許可（cookie 付き）をそのまま返す
        if (!res.getHeader('Access-Control-Allow-Origin')) res.set('Access-Control-Allow-Origin', '*');
        res.set('Accept-Ranges', 'bytes');
        // 長く cache させる頭は、中身を読めると分かってから付ける（DB の失敗・消えた素材の応答を cache させない）
        const media = () => setMediaHeaders(res, head.hash, head.contentType);
        res.set('ETag', `"${head.hash}"`);
        if (req.fresh) {
            media();
            return res.status(304).end();
        }

        const size = head.byteSize;
        // If-Range が今の ETag でなければ（日付の形も）範囲を無視して全部を返す
        const ifRange = req.get('if-range');
        const range: ByteRange =
            ifRange && ifRange !== `"${head.hash}"` ? { kind: 'whole' } : parseByteRange(req.get('range'), size);
        if (range.kind === 'unsatisfiable') {
            return res
                .status(416)
                .set({ 'Content-Range': `bytes */${size}`, 'Cache-Control': 'no-store' })
                .end();
        }
        const { start, end } = range.kind === 'partial' ? range : { start: 0, end: size - 1 };
        const length = end + 1 - start;
        if (req.method === 'HEAD' || length <= 0) {
            media();
            if (range.kind === 'partial') res.status(206).set('Content-Range', `bytes ${start}-${end}/${size}`);
            return res.set('Content-Length', String(Math.max(0, length))).end();
        }

        const readAt = (offset: number) =>
            deps.assets.read(head.hash, offset, Math.min(ASSET_READ_CHUNK_BYTES, end + 1 - offset));
        // 最初の分を読めてから頭を送る（大きさを引いた後に消されていれば 404、DB が読めなければ 503 にできる）
        const first = await readAt(start).then(
            (bytes) => ({ bytes: bytes?.byteLength ? bytes : null }),
            () => null,
        );
        if (!first?.bytes) res.removeHeader('ETag');
        if (!first) {
            return res
                .status(503)
                .set({ 'Cache-Control': 'no-store', 'Retry-After': '5' })
                .json({ error: '素材を読めませんでした。少し待ってから試してください' });
        }
        if (!first.bytes) return sendImageNotFound(res);
        const firstBytes = first.bytes;
        media();
        if (range.kind === 'partial') res.status(206).set('Content-Range', `bytes ${start}-${end}/${size}`);
        res.set('Content-Length', String(length));
        const rest = async function* () {
            yield firstBytes;
            for (const offset of chunkOffsets(start, end, ASSET_READ_CHUNK_BYTES).slice(1)) {
                const part = await readAt(offset);
                // 送っている途中で消された。Content-Length はもう送ったので、切って途中までだと分からせる
                if (!part?.byteLength) throw new Error('素材を読み切れませんでした');
                yield part;
            }
        };
        // 見る側が途中で閉じたら（動画の要素はよく閉じる）、残りを DB から読まずにやめる
        await pipeline(Readable.from(rest()), res).catch(() => res.destroy());
    });

    router.use(
        imageBodyErrors(
            WORLD_ASSET_VIDEO_MAX_BYTES,
            `動画は ${formatBytes(WORLD_ASSET_VIDEO_MAX_BYTES)} まで、画像は ${formatBytes(WORLD_ASSET_MAX_BYTES)} までです`,
        ),
    );
    return router;
}
