import { type ApiDeps, type ApiSmokeContext, need } from './apiContext.ts';
import { expectStatus, isRecord, jsonOf, preview, type RawResponse, requestJson, requestRaw, textOf } from './http.ts';
import { containsText, EBML_MAGIC, gradientPng, isWebp, minimalWebm, startsWith } from './media.ts';
import type { Step } from './steps.ts';
import {
    ASSET_VERSION_LENGTH,
    assetBaseOf,
    assetContentTypeOf,
    assetPathOf,
    assetVersionOf,
    type DriveAsset,
    driveFileOf,
    integrityOfDriveHash,
    mediaUrlsOf,
    parseDriveAsset,
    servedMediaProblems,
    smokeWorldDefinition,
} from './worldAssets.ts';

/** 公式の Home（リポジトリの worlds/default.yaml。素材を default.assets/ に含めている） */
export const HOME_WORLD = 'default';

const IMAGE_SIZE = { width: 8, height: 8 };
const VIDEO_SIZE = { width: 16, height: 16 };
/** どのワールドの spec.assets にも無い、形だけ正しいドライブのファイル名 */
const UNDECLARED_DRIVE_FILE = `${'A'.repeat(43)}.webp`;

const ANY = { accept: '*/*' };

/** 公式の Home に含めた素材（リポジトリのワールドのファイルを配る） */
export function homeAssetSteps({ fetchFn, target }: ApiDeps): Step<ApiSmokeContext>[] {
    return [
        {
            name: `Home（${HOME_WORLD}）に含めた素材を配る（形式・CSP の sandbox・?v= と中身・宣言の無いパスは 404）`,
            run: async (context) => {
                const world = await requestJson(fetchFn, target, `/api/v1/worlds/${HOME_WORLD}`);
                if (!isRecord(world) || typeof world.url !== 'string') {
                    throw new Error(`Home に url がありません: ${preview(world)}`);
                }
                const base = assetBaseOf(world.url);
                const urls = mediaUrlsOf(world);
                const inside = urls.filter((url) => assetPathOf(url, base) !== null);
                if (inside.length === 0) {
                    throw new Error(
                        `Home の画像が ${base} を指していません（素材をワールドに含める機能より前の版かもしれません）: ${preview(urls)}`,
                    );
                }
                const outside = urls.filter((url) => assetPathOf(url, base) === null);
                if (outside.length > 0)
                    throw new Error(`Home の画像に ${base} の外を指すものがあります: ${preview(outside)}`);

                const problems = await Promise.all(
                    inside.map(async (url) => {
                        const path = assetPathOf(url, base) ?? url;
                        const version = assetVersionOf(url);
                        const contentType = assetContentTypeOf(path);
                        if (!contentType) return [`${path}: 含められない拡張子です`];
                        const served = await requestRaw(fetchFn, target, url, { headers: ANY });
                        return [
                            ...(version?.length === ASSET_VERSION_LENGTH
                                ? []
                                : [`URL の ?v= が ${ASSET_VERSION_LENGTH} 文字ではありません（${version ?? '無し'}）`]),
                            ...servedMediaProblems(served, { contentType, hashPrefix: version ?? undefined }),
                        ].map((problem) => `${path}: ${problem}`);
                    }),
                );
                const found = problems.flat();
                if (found.length > 0) throw new Error(found.join('\n'));

                const undeclared = await requestRaw(fetchFn, target, `${base}smoke-undeclared.svg`, { headers: ANY });
                expectStatus(undeclared, 404, 'spec.assets に無いパス');
                return context;
            },
        },
    ];
}

/**
 * ドライブ（`/api/v1/assets`）に画像・動画を上げ、それを含めたワールドを保存して読み、素材の URL をたどる。
 * ドライブにない素材を含めたワールドは保存できないことも確かめる。最後にワールドと素材を消す。
 */
export function driveWorldSteps({ fetchFn, target }: ApiDeps, runId: string): Step<ApiSmokeContext>[] {
    const worldName = `smoke-${runId}`;
    const videoTitle = `smoke-secret-${runId}`;
    const video = minimalWebm({ ...VIDEO_SIZE, title: videoTitle });
    const cookieOf = (context: ApiSmokeContext) => need(context.alice.session, 'ログイン').cookie;

    const upload = async (context: ApiSmokeContext, data: Uint8Array<ArrayBuffer>, contentType: string) => {
        const raw = await requestRaw(fetchFn, target, '/api/v1/assets', {
            method: 'POST',
            bytes: { data, contentType },
            cookie: cookieOf(context),
        });
        return jsonOf(expectStatus(raw, 201, 'アップロード'));
    };

    /** 配った素材の問題（全体・Range） */
    const servedProblems = async (asset: DriveAsset, firstBytes: readonly number[]) => {
        const whole = await requestRaw(fetchFn, target, asset.url, { headers: ANY });
        const part = await requestRaw(fetchFn, target, asset.url, {
            headers: { ...ANY, range: `bytes=0-${firstBytes.length - 1}` },
        });
        const range = `bytes 0-${firstBytes.length - 1}/${whole.bytes.length}`;
        return {
            whole,
            problems: [
                ...servedMediaProblems(whole, { contentType: asset.contentType, hashPrefix: asset.hash }),
                ...(whole.bytes.length === asset.bytes
                    ? []
                    : [`大きさが ${whole.bytes.length}（応答の bytes は ${asset.bytes}）`]),
                ...(part.status === 206 ? [] : [`Range に ${part.status} を返しました（206 のはず）`]),
                ...(part.headers.get('content-range') === range
                    ? []
                    : [`Content-Range が ${part.headers.get('content-range') ?? '無し'}（${range} のはず）`]),
                ...(part.bytes.length === firstBytes.length && startsWith(part.bytes, firstBytes)
                    ? []
                    : ['Range で返した中身が頭のバイトと合いません']),
            ],
        };
    };

    const failIf = (problems: readonly string[], what: string) => {
        if (problems.length > 0) throw new Error(`${what}: ${problems.join(' / ')}`);
    };

    return [
        {
            name: 'ドライブに画像を上げる（PNG を WebP に作り直す）',
            run: async (context) => {
                const asset = parseDriveAsset(
                    await upload(context, gradientPng(IMAGE_SIZE.width, IMAGE_SIZE.height), 'image/png'),
                    'image/webp',
                );
                if (asset.width !== IMAGE_SIZE.width || asset.height !== IMAGE_SIZE.height) {
                    throw new Error(`画像の大きさが ${asset.width}x${asset.height} になりました（8x8 のはず）`);
                }
                return { ...context, driveImage: asset };
            },
        },
        {
            name: 'ドライブの画像を配る（WebP・URL のハッシュと中身・Range）',
            run: async (context) => {
                const asset = need(context.driveImage, 'ドライブの画像');
                // Range では頭の RIFF の 4 バイトを読む（WEBP の印は全体で確かめる）
                const { whole, problems } = await servedProblems(asset, [0x52, 0x49, 0x46, 0x46]);
                failIf([...problems, ...(isWebp(whole.bytes) ? [] : ['中身が WebP ではありません'])], asset.url);
                return context;
            },
        },
        {
            name: 'ドライブに動画を上げる（WebM。メタデータを消し、変換せずに置く）',
            run: async (context) => {
                const asset = parseDriveAsset(await upload(context, video, 'video/webm'), 'video/webm');
                if (asset.width !== VIDEO_SIZE.width || asset.height !== VIDEO_SIZE.height) {
                    throw new Error(`動画の大きさが ${asset.width}x${asset.height} になりました（16x16 のはず）`);
                }
                return { ...context, driveVideo: asset };
            },
        },
        {
            name: 'ドライブの動画を配る（同じ大きさで Title を消した中身・Range）',
            run: async (context) => {
                const asset = need(context.driveVideo, 'ドライブの動画');
                const { whole, problems } = await servedProblems(asset, [...EBML_MAGIC]);
                failIf(
                    [
                        ...problems,
                        ...(whole.bytes.length === video.length
                            ? []
                            : [`大きさが変わりました（${video.length} → ${whole.bytes.length}。変換せずに置くはず）`]),
                        ...(containsText(whole.bytes, videoTitle) ? ['Info の Title が消えていません'] : []),
                        ...(containsText(whole.bytes, 'webm') ? [] : ['DocType（webm）が残っていません']),
                    ],
                    asset.url,
                );
                return context;
            },
        },
        {
            name: 'ドライブの素材を含めたワールドを保存する（v1alpha2・asset:<hash>.webp・署名なし）',
            run: async (context) => {
                const imageAsset = need(context.driveImage, 'ドライブの画像');
                const videoAsset = need(context.driveVideo, 'ドライブの動画');
                const image = driveFileOf(imageAsset);
                const videoFile = driveFileOf(videoAsset);
                const definition = smokeWorldDefinition({
                    name: worldName,
                    image,
                    video: videoFile,
                    assets: {
                        [image]: integrityOfDriveHash(imageAsset.hash),
                        [videoFile]: integrityOfDriveHash(videoAsset.hash),
                    },
                });
                const saved = await requestJson(fetchFn, target, '/api/v1/worlds', {
                    method: 'PUT',
                    body: { yaml: JSON.stringify(definition) },
                    cookie: cookieOf(context),
                });
                if (!isRecord(saved) || typeof saved.id !== 'string' || typeof saved.url !== 'string') {
                    throw new Error(`保存の応答に id・url がありません: ${preview(saved)}`);
                }
                const handle = context.alice.account.handle;
                const expected = `/api/v1/authors/${handle}/worlds/${worldName}.yaml`;
                if (!saved.url.endsWith(expected)) throw new Error(`url が ${expected} で終わりません: ${saved.url}`);
                return { ...context, savedWorld: { id: saved.id, name: worldName, url: saved.url } };
            },
        },
        {
            name: '保存したワールドを読むと、素材が <名前>.assets/<hash>.<拡張子>?v= の URL になる',
            run: async (context) => {
                const world = need(context.savedWorld, '保存したワールド');
                const handle = context.alice.account.handle;
                const resolved = await requestJson(fetchFn, target, `/api/v1/authors/${handle}/worlds/${world.name}`);
                const expected = resolvedAssetUrls(context);
                const record = isRecord(resolved) ? resolved : {};
                const environment = isRecord(record.environment) ? record.environment : {};
                const pictures = mediaUrlsOf({ initialEntities: record.initialEntities });
                const wrong = [
                    ['thumbnail', record.thumbnail, expected.thumbnail],
                    ['core:image の src', pictures[0], expected.image],
                    ['environment.backgroundVideo', environment.backgroundVideo, expected.backgroundVideo],
                ].filter(([, actual, want]) => actual !== want);
                if (wrong.length > 0) {
                    throw new Error(
                        wrong
                            .map(([what, actual, want]) => `${what} が ${String(actual)}（${want} のはず）`)
                            .join('\n'),
                    );
                }
                return context;
            },
        },
        {
            name: 'ワールドの素材の URL はドライブへ 302 で回し、たどると素材が返る（宣言の無いパスは 404）',
            run: async (context) => {
                const urls = resolvedAssetUrls(context);
                const checks = [
                    { url: urls.image, asset: need(context.driveImage, 'ドライブの画像') },
                    { url: urls.backgroundVideo, asset: need(context.driveVideo, 'ドライブの動画') },
                ];
                const problems = await Promise.all(
                    checks.map(async ({ url, asset }) => {
                        const redirect = await requestRaw(fetchFn, target, url, { headers: ANY });
                        const location = redirect.headers.get('location');
                        const drivePath = `/api/v1/assets/${driveFileOf(asset)}`;
                        if (redirect.status !== 302 || location !== drivePath) {
                            return [
                                `${url}: ${redirect.status}・Location ${location ?? '無し'}（302・${drivePath} のはず）`,
                            ];
                        }
                        const served = await requestRaw(fetchFn, target, new URL(location, url).toString(), {
                            headers: ANY,
                        });
                        return servedMediaProblems(served, {
                            contentType: asset.contentType,
                            hashPrefix: asset.hash,
                        }).map((problem) => `${location}: ${problem}`);
                    }),
                );
                failIf(problems.flat(), '素材の URL');
                const world = need(context.savedWorld, '保存したワールド');
                const undeclared = await requestRaw(
                    fetchFn,
                    target,
                    `${assetBaseOf(world.url)}${UNDECLARED_DRIVE_FILE}`,
                    {
                        headers: ANY,
                    },
                );
                expectStatus(undeclared, 404, 'spec.assets に無いドライブのファイル名');
                return context;
            },
        },
        {
            name: 'ドライブにない素材（hill.svg）・ハッシュの合わない素材を含めたワールドは 400 で断る',
            run: async (context) => {
                const imageAsset = need(context.driveImage, 'ドライブの画像');
                const image = driveFileOf(imageAsset);
                const rejectedName = `${worldName}-rejected`;
                const cases = [
                    {
                        path: 'hill.svg',
                        definition: smokeWorldDefinition({
                            name: rejectedName,
                            image: 'hill.svg',
                            assets: { 'hill.svg': integrityOfDriveHash('A'.repeat(43)) },
                        }),
                    },
                    {
                        path: image,
                        definition: smokeWorldDefinition({
                            name: rejectedName,
                            image,
                            assets: { [image]: integrityOfDriveHash(need(context.driveVideo, 'ドライブの動画').hash) },
                        }),
                    },
                ];
                const problems = await Promise.all(
                    cases.map(async ({ path, definition }) => {
                        const raw = await requestRaw(fetchFn, target, '/api/v1/worlds', {
                            method: 'PUT',
                            body: { yaml: JSON.stringify(definition) },
                            cookie: cookieOf(context),
                        });
                        return rejectionProblem(raw, path);
                    }),
                );
                failIf(problems.flat(), '保存できてはいけないワールド');
                return context;
            },
        },
        {
            name: '後片付け（保存したワールドと、ドライブに上げた素材を消す）',
            always: true,
            run: async (context) => {
                const session = context.alice.session;
                if (!session) return context;
                const world = context.savedWorld;
                if (world) {
                    await requestJson(fetchFn, target, `/api/v1/worlds/${encodeURIComponent(world.id)}`, {
                        method: 'DELETE',
                        cookie: session.cookie,
                    });
                }
                const assets = [context.driveImage, context.driveVideo].filter(
                    (asset): asset is DriveAsset => asset !== undefined,
                );
                const removed = await Promise.allSettled(
                    assets.map((asset) =>
                        requestJson(fetchFn, target, `/api/v1/assets/${driveFileOf(asset)}`, {
                            method: 'DELETE',
                            cookie: session.cookie,
                        }),
                    ),
                );
                const failed = removed.flatMap((result) =>
                    result.status === 'rejected'
                        ? [String(result.reason instanceof Error ? result.reason.message : result.reason)]
                        : [],
                );
                if (failed.length > 0) throw new Error(`素材を消せませんでした: ${failed.join(' / ')}`);
                return { ...context, savedWorld: undefined, driveImage: undefined, driveVideo: undefined };
            },
        },
    ];
}

/** 保存したワールドを読んだときの、素材の URL（読む側がワールドの URL の隣に決める。`?v=` はハッシュの頭） */
function resolvedAssetUrls(context: ApiSmokeContext) {
    const world = need(context.savedWorld, '保存したワールド');
    const image = need(context.driveImage, 'ドライブの画像');
    const video = need(context.driveVideo, 'ドライブの動画');
    const base = assetBaseOf(world.url);
    const urlOf = (asset: DriveAsset) => `${base}${driveFileOf(asset)}?v=${asset.hash.slice(0, ASSET_VERSION_LENGTH)}`;
    return { thumbnail: urlOf(image), image: urlOf(image), backgroundVideo: urlOf(video) };
}

/** 保存を断った応答の問題（400・invalid-definition・理由にパスを含む） */
function rejectionProblem(raw: RawResponse, path: string): string[] {
    const body = jsonOf(raw);
    const code = isRecord(body) ? body.code : undefined;
    const error = isRecord(body) && typeof body.error === 'string' ? body.error : '';
    if (raw.status === 400 && code === 'invalid-definition' && error.includes(path)) return [];
    return [`${path}: ${raw.status}（400・invalid-definition・理由に ${path} のはず）: ${preview(textOf(raw))}`];
}
