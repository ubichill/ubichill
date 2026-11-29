import { Router } from 'express';
import type { WorldAssetFiles } from '../services/worlds/worldAssetFiles';
import { logger } from '../utils/logger';
import { mediaSafetyHeaders, sendImageNotFound } from './imageHttp';

export interface WorldAssetFilesRouterDeps {
    files: Pick<WorldAssetFiles, 'find'>;
}

/** ドライブへ回す先は中身のハッシュで決まり変わらないので、少しだけ cache させる（外したパスも数分は回る） */
const DRIVE_REDIRECT_CACHE = 'public, max-age=300';

/**
 * GET /api/v1/authors/:handle/worlds/:name.assets/<パス>（HEAD も）
 * ワールドに含めた素材（定義の `spec.assets` に書いたもの）。ワールドの YAML と同じく、プライベートのワールドのものも配る。
 * - リポジトリのワールド: ファイルを配る（Range・ETag）。同じパスの中身が次の版で変わり得るので、毎回確かめさせる（no-cache）
 * - DB のワールド: ドライブの素材へ 302 で回す。Location はこの origin の中のパスにする（読んだ URL の origin のまま辿れる）
 * - `?v=`（中身のハッシュから作った印）が今配る中身のものでなければ、どちらも 404（no-store）にする
 * どちらもほかのオリジンの <img>・<video>・fetch から読める（Access-Control-Allow-Origin・Cross-Origin-Resource-Policy）。
 * 1 段だけの `:file`（`<name>.yaml` など）とは区切りの数が違うので取り合わない。
 */
export function createWorldAssetFilesRouter(deps: WorldAssetFilesRouterDeps): Router {
    const router = Router();

    router.get('/:handle/worlds/:name.assets/*path', async (req, res) => {
        try {
            const segments = req.params.path;
            // `%2F` で区切りを 1 段の中に入れた URL は断る（同じファイルに URL を 2 つ作らない）
            const found = segments.some((segment) => segment.includes('/'))
                ? undefined
                : await deps.files.find(req.params.handle, req.params.name, segments.join('/'), req.query.v);
            if (!found) return sendImageNotFound(res);
            // このサーバーのフロントには cors() が付けた許可（cookie 付き）をそのまま返す
            if (!res.getHeader('Access-Control-Allow-Origin')) res.set('Access-Control-Allow-Origin', '*');
            if (found.kind === 'drive') {
                res.set({ 'Cache-Control': DRIVE_REDIRECT_CACHE, 'Cross-Origin-Resource-Policy': 'cross-origin' });
                return res.redirect(302, found.location);
            }
            res.set({
                ...mediaSafetyHeaders(found.contentType),
                'Content-Type': found.contentType,
                'Cache-Control': 'no-cache',
                ETag: `"${found.integrity}"`,
            });
            // ETag は中身のハッシュ（send は先に付けた ETag で 304・If-Range を判断する）。更新時刻は使わない
            res.sendFile(
                found.path,
                { root: found.root, dotfiles: 'allow', etag: false, lastModified: false, cacheControl: false },
                (error?: Error & { status?: number }) => {
                    if (!error || res.headersSent) return;
                    res.removeHeader('ETag');
                    const status = error.status ?? 500;
                    if (status === 404) return sendImageNotFound(res);
                    if (status >= 500) logger.error(`ワールドの素材 ${found.root}/${found.path} を配れません`, error);
                    // 416（範囲の外）は send が Content-Range を付けている
                    res.status(status).set('Cache-Control', 'no-store').end();
                },
            );
        } catch (error) {
            logger.error('ワールドの素材の取得エラー:', error);
            res.status(500).json({ error: 'Internal server error' });
        }
    });

    return router;
}
