import { HANDLE_PATTERN, WORLD_VISIBILITY_HEADER } from '@ubichill/shared';
import { Router } from 'express';
import { publishingEnvironmentService } from '../services/authors/publishingEnvironmentService';
import { modCatalog, modDescriptor } from '../services/mods/catalog';
import { worldAssetFileService } from '../services/worlds/worldAssetFileService';
import { worldRegistry } from '../services/worlds/worldRegistry';
import { logger } from '../utils/logger';
import { createWorldAssetFilesRouter } from './worldAssetFiles';

/**
 * GET /api/v1/authors/:handle/signing-keys
 *
 * このサーバーの作者アカウントの公開環境の鍵一覧（WebFinger の links から辿る）。ほかのサーバーはこれで
 * 署名鍵がその作者の有効な鍵かを確かめる。取り消した鍵も revokedAt 付きで返す。公開情報のみ。
 */
const router = Router();

router.get('/:handle/mods/:name', async (req, res) => {
    res.set('Access-Control-Allow-Origin', '*');
    const descriptor = await modDescriptor(req.params.handle, req.params.name);
    if (!descriptor) return res.status(404).json({ error: '公開先で作者を確認できる mod が見つかりません' });
    res.set('Cache-Control', 'public, max-age=60');
    return res.json(descriptor);
});
router.get('/:handle/mods', async (req, res) => {
    const offset = Number(req.query.offset ?? 0);
    if (!HANDLE_PATTERN.test(req.params.handle) || !Number.isSafeInteger(offset) || offset < 0 || offset > 10000)
        return res.status(400).json({ error: '指定が不正です' });
    res.set('Access-Control-Allow-Origin', '*');
    return res.json(await modCatalog('', offset, req.params.handle));
});

router.get('/:handle/signing-keys', async (req, res) => {
    const { handle } = req.params;
    const keys = HANDLE_PATTERN.test(handle) ? await publishingEnvironmentService.signingKeysOf(handle) : undefined;
    if (!keys) {
        res.status(404).json({ error: 'Not found' });
        return;
    }
    res.set('Access-Control-Allow-Origin', '*');
    // 取り消しを早く届けるため短くする
    res.set('Cache-Control', 'public, max-age=60');
    res.json(keys);
});

// GET /api/v1/authors/:handle/worlds/:name.assets/<パス>（ワールドに含めた素材）
router.use(createWorldAssetFilesRouter({ files: worldAssetFileService }));

/**
 * GET /api/v1/authors/:handle/worlds/:name.yaml（と兄弟の .lock.json / .sig.json）
 * ワールドの公開の URL（共有 URL `/@handle/name` から決まる）。DB のワールドもリポジトリのワールドも、外部ホストと同じ形で配る。
 * DB のワールドには公開範囲のヘッダー（`Ubichill-World-Visibility: private|public`）を付ける。
 * GET /api/v1/authors/:handle/worlds/:name は画面向けの ResolvedWorld(JSON)。名前を変えたワールドは以前の名前でもたどれる。
 */
router.get('/:handle/worlds/:file', async (req, res) => {
    try {
        const { handle, file } = req.params;
        if (file.includes('.')) {
            const found = await worldRegistry.worldFile(handle, file);
            if (!found) {
                res.status(404).json({ error: 'Not found' });
                return;
            }
            res.set('Access-Control-Allow-Origin', '*');
            // 更新・署名し直しをすぐ届ける（ETag で再検証する）
            res.set('Cache-Control', 'no-cache');
            res.type(found.contentType);
            if ('path' in found) {
                res.sendFile(found.path);
                return;
            }
            // プライベートでも配る（作者の部屋に入る人・ほかのサーバーが読む）。部屋を作らせるかは読む側のサーバーが決める
            res.set(WORLD_VISIBILITY_HEADER, found.visibility);
            res.set('Access-Control-Expose-Headers', WORLD_VISIBILITY_HEADER);
            res.send(found.body);
            return;
        }
        const resolution = await worldRegistry.resolveByAuthorName(handle, file);
        if (!resolution.ok) {
            res.status(resolution.reason === 'integrity' ? 422 : 404).json({
                error: resolution.message,
                code: resolution.reason,
            });
            return;
        }
        res.json({ ...resolution.world, sharePath: await worldRegistry.externalSharePath(resolution.world) });
    } catch (error) {
        logger.error('ワールド取得エラー:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

export { router };
