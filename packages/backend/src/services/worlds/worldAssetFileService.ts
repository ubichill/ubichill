/** ワールドのレジストリ・DB・ファイルにつないだ、ワールドに含めた素材の配り方。規則は worldAssetFiles.ts。 */
import { worldRepository } from '@ubichill/db';
import { logger } from '../../utils/logger';
import { createWorldAssetFiles, fileIntegrity, regularFileStat } from './worldAssetFiles';
import { worldRegistry } from './worldRegistry';

export const worldAssetFileService = createWorldAssetFiles({
    locate: (handle, name) => worldRegistry.worldAssetHost(handle, name),
    retainedDefinitions: async (worldId) =>
        (await worldRepository.listVersions(worldId)).map((version) => version.definition),
    stat: regularFileStat,
    digest: fileIntegrity,
    report: (message) => logger.error(message),
    now: Date.now,
});
