import { isRecord, preview } from './http.ts';
import { sha256Base64Url } from './media.ts';

/**
 * ワールドに含めた素材（`spec.assets` と `asset:<パス>`、docs/worlds/FORMAT.md「ワールドに含める素材」）を、
 * 外から確かめるための読み書き。本体の実装（@ubichill/shared の assetRefs.ts）は使わず、仕様どおりに外から見る。
 */

/** 読む側が素材の URL に付ける `?v=` の長さ（中身のハッシュの頭） */
export const ASSET_VERSION_LENGTH = 16;

/** 含められる素材の拡張子と、配るときの Content-Type（@ubichill/core-components の ASSET_PATH_TYPES と同じ） */
const ASSET_TYPES: Readonly<Record<string, string>> = {
    svg: 'image/svg+xml',
    webp: 'image/webp',
    png: 'image/png',
    jpg: 'image/jpeg',
    gif: 'image/gif',
    avif: 'image/avif',
    mp4: 'video/mp4',
    webm: 'video/webm',
};

/** ワールドの URL（`.../<名前>.yaml`）から、素材を置く場所（`.../<名前>.assets/`） */
export function assetBaseOf(worldUrl: string): string {
    const clean = worldUrl.split(/[?#]/, 1)[0] ?? worldUrl;
    return `${clean.replace(/\.ya?ml$/i, '')}.assets/`;
}

/** 素材の URL のうち `<名前>.assets/` の後ろのパス（`?v=` は除く）。base の下でなければ null */
export function assetPathOf(url: string, base: string): string | null {
    const clean = url.split(/[?#]/, 1)[0] ?? url;
    if (!clean.startsWith(base) || clean.length === base.length) return null;
    return clean.slice(base.length).split('/').map(decodeURIComponent).join('/');
}

/** 素材の URL の `?v=`（無ければ null） */
export function assetVersionOf(url: string): string | null {
    try {
        return new URL(url).searchParams.get('v');
    } catch {
        return null;
    }
}

/** パスの拡張子から決まる、配るときの Content-Type（含められない拡張子は null） */
export function assetContentTypeOf(path: string): string | null {
    const dot = path.lastIndexOf('.');
    const extension = dot < 0 ? '' : path.slice(dot + 1);
    return Object.hasOwn(ASSET_TYPES, extension) ? (ASSET_TYPES[extension] ?? null) : null;
}

/** Content-Type の頭（`; charset=...` を除いて小文字） */
export function mediaTypeOf(contentType: string | null): string {
    return (contentType ?? '').split(';', 1)[0]?.trim().toLowerCase() ?? '';
}

/** 画面向けに解決したワールド（ResolvedWorld の JSON）の中の、素材が入る場所の URL（サムネイル・背景・core:image の src） */
export function mediaUrlsOf(world: unknown): string[] {
    if (!isRecord(world)) return [];
    const environment = isRecord(world.environment) ? world.environment : {};
    const urls = [
        world.thumbnail,
        environment.backgroundImage,
        environment.backgroundVideo,
        ...entityImageSources(world.initialEntities),
    ].filter((value): value is string => typeof value === 'string' && value !== '');
    return [...new Set(urls)];
}

function entityImageSources(entities: unknown): unknown[] {
    if (!Array.isArray(entities)) return [];
    return entities.filter(isRecord).flatMap((entity) => {
        const components = Array.isArray(entity.components) ? entity.components.filter(isRecord) : [];
        const own = components
            .filter((component) => component.type === 'core:image' && isRecord(component.data))
            .map((component) => (isRecord(component.data) ? component.data.src : undefined));
        return [...own, ...entityImageSources(entity.children)];
    });
}

/** ドライブのハッシュ（SHA-256 の base64url）を素材のハッシュ（SRI）にする */
export function integrityOfDriveHash(hash: string): string {
    return `sha256-${hash.replace(/-/g, '+').replace(/_/g, '/')}=`;
}

export interface SmokeWorldOptions {
    readonly name: string;
    /** 素材のパス → ハッシュ（SRI） */
    readonly assets: Readonly<Record<string, string>>;
    /** core:image とサムネイルに使う画像のパス */
    readonly image: string;
    /** 背景の動画のパス（無ければ背景は色だけ） */
    readonly video?: string;
}

/** 素材を含めたワールドの定義（YAML は JSON の上位なので、JSON にしてそのまま送れる） */
export function smokeWorldDefinition({ name, assets, image, video }: SmokeWorldOptions) {
    return {
        apiVersion: 'ubichill.com/v1alpha2',
        kind: 'World',
        metadata: { name, version: '0.0.1' },
        spec: {
            displayName: `スモーク ${name}`,
            thumbnail: `asset:${image}`,
            capacity: { default: 2, max: 2 },
            environment: {
                backgroundColor: '#101820',
                worldSize: { width: 800, height: 600 },
                ...(video ? { backgroundVideo: `asset:${video}` } : {}),
            },
            assets,
            initialEntities: [
                {
                    id: 'picture',
                    tags: [],
                    children: [],
                    transform: { x: 100, y: 100, z: 0, w: 200, h: 200, scale: 1, rotation: 0 },
                    components: [{ type: 'core:image', data: { src: `asset:${image}`, fit: 'contain', alt: '' } }],
                },
            ],
        },
    };
}

/** ドライブに上げた素材（`POST /api/v1/assets` の応答のうち、確かめに使うもの） */
export interface DriveAsset {
    /** 中身の SHA-256 の base64url（URL のファイル名になる） */
    readonly hash: string;
    readonly url: string;
    readonly contentType: string;
    readonly width: number;
    readonly height: number;
    readonly bytes: number;
}

const DRIVE_HASH = /^[A-Za-z0-9_-]{43}$/;
const DRIVE_EXTENSIONS: Readonly<Record<string, string>> = {
    'image/webp': 'webp',
    'video/mp4': 'mp4',
    'video/webm': 'webm',
};

/** ドライブの素材のファイル名（`<hash>.<拡張子>`。ワールドに含めるときのパスにもなる） */
export function driveFileOf(asset: Pick<DriveAsset, 'hash' | 'contentType'>): string {
    const extension = DRIVE_EXTENSIONS[asset.contentType];
    if (!extension) throw new Error(`ドライブの素材の形式ではありません: ${asset.contentType}`);
    return `${asset.hash}.${extension}`;
}

/** アップロードの応答を読む。形式が違う・URL のファイル名がハッシュと合わなければ投げる */
export function parseDriveAsset(value: unknown, expectedType: string): DriveAsset {
    if (
        !isRecord(value) ||
        typeof value.hash !== 'string' ||
        typeof value.url !== 'string' ||
        typeof value.contentType !== 'string' ||
        typeof value.width !== 'number' ||
        typeof value.height !== 'number' ||
        typeof value.bytes !== 'number'
    ) {
        throw new Error(
            `アップロードの応答に hash・url・contentType・width・height・bytes がありません: ${preview(value)}`,
        );
    }
    if (!DRIVE_HASH.test(value.hash)) throw new Error(`hash が SHA-256 の base64url ではありません: ${value.hash}`);
    if (value.contentType !== expectedType) {
        throw new Error(`${expectedType} として置かれるはずが ${value.contentType} になりました`);
    }
    const asset: DriveAsset = {
        hash: value.hash,
        url: value.url,
        contentType: value.contentType,
        width: value.width,
        height: value.height,
        bytes: value.bytes,
    };
    const path = `/api/v1/assets/${driveFileOf(asset)}`;
    if (!value.url.endsWith(path)) throw new Error(`url が ${path} で終わりません: ${value.url}`);
    return asset;
}

/** 配った画像・動画の応答（状態・頭・本文） */
export interface ServedMedia {
    readonly status: number;
    readonly headers: Headers;
    readonly bytes: Uint8Array;
}

export interface MediaExpectation {
    readonly contentType: string;
    /** 中身の SHA-256（base64url）がこれで始まる（ドライブはハッシュ全体、ワールドの素材は `?v=`） */
    readonly hashPrefix?: string;
}

/**
 * 配った画像・動画の問題（無ければ空）。200 で、形式が拡張子どおりで、中身があり、直接開かれても何も実行させない頭
 * （nosniff・CSP の sandbox）が付いていること。hashPrefix があれば中身がそのハッシュであること（CDN に古い中身が残っていない）。
 */
export function servedMediaProblems(response: ServedMedia, expectation: MediaExpectation): string[] {
    if (response.status !== 200) return [`${response.status} を返しました（200 のはず）`];
    const type = mediaTypeOf(response.headers.get('content-type'));
    const csp = response.headers.get('content-security-policy') ?? '';
    const actualHash = sha256Base64Url(response.bytes);
    return [
        ...(type === expectation.contentType
            ? []
            : [`Content-Type が ${type || '無し'}（${expectation.contentType} のはず）`]),
        ...(response.bytes.length > 0 ? [] : ['本文が空です']),
        ...(response.headers.get('x-content-type-options') === 'nosniff'
            ? []
            : ['X-Content-Type-Options: nosniff がありません']),
        ...(/(^|;)\s*sandbox\s*(;|$)/.test(csp)
            ? []
            : [`Content-Security-Policy に sandbox がありません（${csp || '無し'}）`]),
        ...(expectation.hashPrefix === undefined || actualHash.startsWith(expectation.hashPrefix)
            ? []
            : [
                  `中身のハッシュ ${actualHash} が ${expectation.hashPrefix} と合いません（古い中身が cache に残っているかもしれません）`,
              ]),
    ];
}
