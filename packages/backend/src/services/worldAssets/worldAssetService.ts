/** 本番の DB・画像の処理につないだワールドの素材と、使われていない素材の掃除。規則は worldAssets.ts・worldAssetSweep.ts。 */
import { worldAssetRepository } from '@ubichill/db';
import {
    ENV_KEYS,
    SERVER_CONFIG,
    WORLD_ASSET_MAX_ANIMATION_PIXELS,
    WORLD_ASSET_MAX_BYTES,
    WORLD_ASSET_MAX_FRAMES,
    WORLD_ASSET_MAX_PIXELS,
    WORLD_ASSET_VIDEO_MAX_BYTES,
} from '@ubichill/shared';
import { createJobGate } from '../../utils/jobGate';
import { logger } from '../../utils/logger';
import { maintenanceGate } from '../cluster/maintenance';
import { processImage } from '../profiles/images/processImage';
import { createSharpCodec } from '../profiles/images/sharpCodec';
import { storageQuotaService } from '../storage/storageService';
import { processVideo } from './video/processVideo';
import { createWorldAssetSweep } from './worldAssetSweep';
import { createWorldAssets } from './worldAssets';

// プロフィール画像と別に絞る（大きい画像を続けて上げられても、アイコンの変更を待たせない）
const imageGate = createJobGate({ concurrency: 2, maxWaiting: 8 });
// 動画は 1 本ずつ（検査はイベントループを止め、DB に書くときに数百 MB を使う）
const videoGate = createJobGate({ concurrency: 1, maxWaiting: 4 });
const codec = createSharpCodec({
    maxPixels: WORLD_ASSET_MAX_PIXELS,
    maxAnimationPixels: WORLD_ASSET_MAX_ANIMATION_PIXELS,
    timeoutSeconds: 20,
});

export const worldAssetService = createWorldAssets({
    repository: worldAssetRepository,
    processImage: (input, target) =>
        imageGate.run(() =>
            processImage(input, target, codec, {
                maxBytes: WORLD_ASSET_MAX_BYTES,
                maxPixels: WORLD_ASSET_MAX_PIXELS,
                animation: { maxFrames: WORLD_ASSET_MAX_FRAMES, maxPixels: WORLD_ASSET_MAX_ANIMATION_PIXELS },
            }),
        ),
    processVideo: (input, sniff) => processVideo(input, sniff, { maxBytes: WORLD_ASSET_VIDEO_MAX_BYTES }),
    videoGate,
    quotaBytes: () => storageQuotaService.worldAssetQuotaBytes(),
    publicBaseUrl: process.env[ENV_KEYS.PUBLIC_BASE_URL] || SERVER_CONFIG.DEV_URL,
});

/** reaper と同じリースを持つ 1 台だけが掃除する */
export const worldAssetSweep = createWorldAssetSweep({
    repository: worldAssetRepository,
    gate: maintenanceGate,
    log: (message) => logger.info(message),
});
