import { WORLD_ASSET_MAX_BYTES } from '@ubichill/shared';
import { perUserLimiter } from '../../lib/rateLimit';
import { requireAuth } from '../../middleware/auth';
import { createUploadSlots } from '../../middleware/uploadSlots';
import { worldAssetService } from '../../services/worldAssets/worldAssetService';
import { storageDeleteLimiter } from '../storageLimiters';
import { createAssetsRouter } from './router';

export const router = createAssetsRouter({
    requireAuth,
    uploadLimiter: perUserLimiter(
        'world-assets',
        10 * 60 * 1000,
        60,
        'アップロードが多すぎます。少し待ってから試してください',
    ),
    // 画像の大きさを越えるもの（動画）は 1 本ずつ。50 MB の動画は DB に書くときに数百 MB を使う（postgres.js は bytea を 16 進の文字列で送る）
    uploadSlots: createUploadSlots({ largeAbove: WORLD_ASSET_MAX_BYTES, small: 6, large: 1 }),
    deleteLimiter: storageDeleteLimiter,
    assets: worldAssetService,
});
