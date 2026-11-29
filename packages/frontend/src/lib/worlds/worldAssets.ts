/**
 * エディタの素材の欄の見せ方（API を呼ばない純粋な部分。呼ぶのは worldAssetsApi.ts）。
 * 欄ごとに受け付ける種類（画像・動画）を決め、上げる前の確かめ・ドライブの一覧の絞り込み・ファイルを選ぶ画面の種類に使う。
 */
import { ASSET_REF_PREFIX } from '@ubichill/core-components';
import {
    formatBytes,
    type StoredFile,
    storedFileMedia,
    WORLD_ASSET_MAX_BYTES,
    WORLD_ASSET_VIDEO_MAX_BYTES,
    type WorldAsset,
    type WorldAssetMedia,
    worldAssetFileOf,
    worldAssetMediaOf,
} from '@ubichill/shared';

/** 欄が受け付ける種類。1 つか、いくつか */
export type AssetAccept = WorldAssetMedia | readonly WorldAssetMedia[];

const MIME_TYPES: Record<WorldAssetMedia, readonly string[]> = {
    image: ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif'],
    video: ['video/mp4', 'video/webm'],
};
const MAX_BYTES: Record<WorldAssetMedia, number> = { image: WORLD_ASSET_MAX_BYTES, video: WORLD_ASSET_VIDEO_MAX_BYTES };
const NAMES: Record<WorldAssetMedia, string> = { image: '画像', video: '動画' };

export const acceptedMedia = (accept: AssetAccept): readonly WorldAssetMedia[] =>
    typeof accept === 'string' ? [accept] : accept;

/** ファイルを選ぶ画面の `accept` */
export const fileInputAccept = (accept: AssetAccept): string =>
    acceptedMedia(accept)
        .flatMap((media) => MIME_TYPES[media])
        .join(',');

/** 種類の呼び方（「画像」「動画」「画像か動画」） */
export const acceptedName = (accept: AssetAccept): string =>
    acceptedMedia(accept)
        .map((media) => NAMES[media])
        .join('か');

/** ブラウザの言うファイルの種類（拡張子から決まる。サーバーは中身で確かめ直す） */
const mediaOfFile = (type: string): WorldAssetMedia | null => {
    if (type.startsWith('image/')) return 'image';
    return MIME_TYPES.video.includes(type) ? 'video' : null;
};

/** 送る前に分かる誤り（種類・大きさ）。問題なければ null */
export function worldAssetFileProblem(
    file: { type: string; size: number },
    accept: AssetAccept = 'image',
): string | null {
    const allowed = acceptedMedia(accept);
    const media = mediaOfFile(file.type);
    if (!media || !allowed.includes(media)) {
        if (file.type === 'video/quicktime' && allowed.includes('video')) {
            return 'MOV は使えません。MP4 か WebM に書き出してから選んでください';
        }
        return `${acceptedName(allowed)}のファイルを選んでください`;
    }
    if (file.size > MAX_BYTES[media]) return `${NAMES[media]}は ${formatBytes(MAX_BYTES[media])} までです`;
    return null;
}

/** 上げた結果が欄に合うか（ブラウザの言う種類と中身が違ったとき）。合えば null */
export function uploadedAssetProblem(asset: Pick<WorldAsset, 'contentType'>, accept: AssetAccept): string | null {
    const allowed = acceptedMedia(accept);
    return allowed.includes(worldAssetMediaOf(asset.contentType))
        ? null
        : `${acceptedName(allowed)}のファイルを選んでください（上げたファイルはストレージに残っています）`;
}

/** ドライブの一覧のうち、この欄で選べるもの */
export const pickableFiles = (files: readonly StoredFile[], accept: AssetAccept): StoredFile[] => {
    const allowed = acceptedMedia(accept);
    return files.filter((file) => allowed.includes(storedFileMedia(file)));
};

/**
 * このサーバーのドライブの素材の URL（上げた・選んだ素材）を、ワールドに含める参照（`asset:<hash>.<拡張子>`）にする。
 * ドライブの URL でなければそのまま返す（外のサイトの素材）。
 */
export function driveAssetRefOf(url: string): string {
    const match = /\/api\/v1\/assets\/([^/?#]+)$/.exec(url);
    const file = match?.[1];
    return file && worldAssetFileOf(file) ? `${ASSET_REF_PREFIX}${file}` : url;
}

/** ワールドに含めた素材のパスが、このサーバーのドライブのファイルなら、その URL（エディタで描くとき）。違えば null */
export const driveAssetUrlOf = (path: string, apiBase: string): string | null =>
    worldAssetFileOf(path) ? `${apiBase}/api/v1/assets/${path}` : null;
