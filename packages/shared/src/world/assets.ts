/**
 * ワールドの素材（作者がこのサーバーに上げ、core:image・背景に使う画像・動く画像・動画）。中身のハッシュで URL を決め、
 * 同じ URL の中身は変わらない。
 */

/** 配る形式（拡張子 → Content-Type）。画像は作り直した WebP（動く画像も）、動画は MP4・WebM をそのまま */
export const WORLD_ASSET_FORMATS = {
    webp: 'image/webp',
    mp4: 'video/mp4',
    webm: 'video/webm',
} as const;
export type WorldAssetExtension = keyof typeof WORLD_ASSET_FORMATS;
export type WorldAssetContentType = (typeof WORLD_ASSET_FORMATS)[WorldAssetExtension];
export type WorldAssetMedia = 'image' | 'video';

/** 画像として送ってよい大きさ */
export const WORLD_ASSET_MAX_BYTES = 10 * 1024 * 1024;
/** 動画 1 本の大きさ */
export const WORLD_ASSET_VIDEO_MAX_BYTES = 50 * 1024 * 1024;
/** 止まった画像の展開してよい画素数（ヘッダを偽った画像も止める） */
export const WORLD_ASSET_MAX_PIXELS = 40_000_000;
/** 動く画像のコマ数 */
export const WORLD_ASSET_MAX_FRAMES = 300;
/** 動く画像の全部のコマを合わせた画素数（展開と作り直しの重さはコマ数 × 画素数で決まる） */
export const WORLD_ASSET_MAX_ANIMATION_PIXELS = 60_000_000;
/** 長い辺をこれ以下に縮める（小さい画像は大きくしない。動く画像はコマごと） */
export const WORLD_ASSET_MAX_EDGE = 2048;
const MB = 1024 * 1024;
const GB = 1024 * MB;
/**
 * 1 人が置ける合計の大きさ（画像は作り直した後の WebP、動画は置いた大きさで数え、画像と動画で分けない）。
 * 管理者がコントロールパネルで min〜max の間で変える。
 * 数は数えない（大きさの上限を上げても、数の上限が先に効いて意味がなくなるため）。
 */
export const WORLD_ASSET_QUOTA_BYTES = { default: 200 * MB, min: 10 * MB, max: 10 * GB } as const;
/** コントロールパネルで選べる値 */
export const WORLD_ASSET_QUOTA_PRESETS: readonly number[] = [50, 100, 200, 500, 1024, 2048, 5120, 10240].map(
    (mb) => mb * MB,
);
/** どのワールドにも使われていない素材を、上げて（上げ直して）から何日で消すか（本人が止められる） */
export const WORLD_ASSET_UNUSED_GRACE_DAYS = 7;

const EXTENSION_OF: Record<WorldAssetContentType, WorldAssetExtension> = {
    'image/webp': 'webp',
    'video/mp4': 'mp4',
    'video/webm': 'webm',
};

export const worldAssetMediaOf = (contentType: WorldAssetContentType): WorldAssetMedia =>
    contentType.startsWith('video/') ? 'video' : 'image';

/** 配信するパス（`PUBLIC_BASE_URL` の後ろに付ける） */
export const worldAssetPath = (hash: string, contentType: WorldAssetContentType): string =>
    `/api/v1/assets/${hash}.${EXTENSION_OF[contentType]}`;

/**
 * 文字列（ワールドの定義）の中で素材を指している部分を探す正規表現（Postgres と JS の両方で同じ意味）。1 つ目の括弧がハッシュ。
 * 使われていない素材の掃除が使う。{@link worldAssetPath} の形（拡張子）を変えたらこれも変える（合わないと、使われている素材を消す）。
 */
export const WORLD_ASSET_REFERENCE_PATTERN = '([A-Za-z0-9_-]{43})\\.(?:webp|mp4|webm)';

const FILE_PATTERN = /^([A-Za-z0-9_-]{43})\.(webp|mp4|webm)$/;
const isExtension = (value: string): value is WorldAssetExtension => Object.hasOwn(WORLD_ASSET_FORMATS, value);

/** `<hash>.<拡張子>` からハッシュ（SHA-256 の base64url）と形式を取り出す。形が違えば null。 */
export function worldAssetFileOf(file: string): { hash: string; contentType: WorldAssetContentType } | null {
    const match = FILE_PATTERN.exec(file);
    const hash = match?.[1];
    const extension = match?.[2];
    if (!hash || !extension || !isExtension(extension)) return null;
    return { hash, contentType: WORLD_ASSET_FORMATS[extension] };
}

/** `<hash>.<拡張子>` からハッシュだけを取り出す。形が違えば null。 */
export const worldAssetHashOf = (file: string): string | null => worldAssetFileOf(file)?.hash ?? null;

/** 上げた素材 */
export interface WorldAsset {
    hash: string;
    url: string;
    contentType: WorldAssetContentType;
    /** コマが 2 つ以上ある画像 */
    animated: boolean;
    width: number;
    height: number;
    bytes: number;
    createdAt: string;
}
