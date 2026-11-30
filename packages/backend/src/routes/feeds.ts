import { isFeedName } from '@ubichill/shared';
import { Router } from 'express';
import type { Feeds } from '../services/feeds/feeds';
import { logger } from '../utils/logger';

export interface FeedsRouterDeps {
    feeds: Pick<Feeds, 'read'>;
}

/**
 * GET /api/v1/feeds/:name?limit=N
 * フィード（本体が配る、ワールドから読める情報）。今あるのは公開のフィードだけで、ログインしなくても読める。
 * 見る人によらない値なので、ブラウザ・CDN にも少しの間 cache させる。
 */
export function createFeedsRouter(deps: FeedsRouterDeps): Router {
    const router = Router();
    router.get('/:name', async (req, res) => {
        const name = req.params.name;
        if (!isFeedName(name)) return res.status(404).json({ error: 'そのフィードはありません' });
        const raw = typeof req.query.limit === 'string' ? Number(req.query.limit) : undefined;
        try {
            const items = await deps.feeds.read(name, raw);
            res.set('Cache-Control', 'public, max-age=10');
            return res.json({ items });
        } catch (error) {
            logger.error(`フィード ${name} を作れませんでした`, error);
            return res.status(503).set('Cache-Control', 'no-store').json({ error: 'いまはフィードを読めません' });
        }
    });
    return router;
}
