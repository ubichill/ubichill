import { WORLD_ASSET_MAX_BYTES, WORLD_ASSET_VIDEO_MAX_BYTES } from '@ubichill/shared';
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
    // 画像の大きさを越えるもの（動画）は backend 1 台で 3 本・1 人 1 本まで。本文を待っている間は 50 MB ずつ持ち、
    // 検査と DB への書き込みは worldAssetService の videoGate で 1 本ずつ。本文は 512 KB/秒（約 4 Mbps）を下回る速さなら切る
    uploadSlots: createUploadSlots({
        largeAbove: WORLD_ASSET_MAX_BYTES,
        small: 6,
        large: 3,
        perUser: 2,
        perUserLarge: 1,
        minBytesPerSecond: 512 * 1024,
        graceMs: 15_000,
        maxBytes: WORLD_ASSET_VIDEO_MAX_BYTES,
    }),
    deleteLimiter: storageDeleteLimiter,
    assets: worldAssetService,
});
