/**
 * ワールドの作者が上げる素材（core:image・背景）。画像は作り直してから置き（EXIF を消し、長い辺を縮めた WebP。動く画像は
 * コマを保った動く WebP）、動画（MP4・WebM）は変換せずにメタデータだけを消して置く。どちらも中身のハッシュを URL にする。
 * 形式は中身の先頭で決める。持ち主ごとに、画像と動画を合わせた大きさの上限（管理者が決める）を掛ける。
 * 一覧は設定の「ストレージ」（services/storage）。
 */
import {
    formatBytes,
    WORLD_ASSET_MAX_EDGE,
    type WorldAsset,
    type WorldAssetContentType,
    worldAssetPath,
} from '@ubichill/shared';
import { JobGateFullError } from '../../utils/jobGate';
import type { ImageRejectionCode, ProcessImageResult } from '../profiles/images/processImage';
import { type ProcessVideoResult, type VideoRejectionCode, videoContainerOf } from './video/processVideo';

export interface WorldAssetBlob {
    hash: string;
    bytes: Uint8Array;
    contentType: WorldAssetContentType;
    animated: boolean;
    width: number;
    height: number;
}

interface WorldAssetRow {
    hash: string;
    contentType: WorldAssetContentType;
    animated: boolean;
    width: number;
    height: number;
    byteSize: number;
    createdAt: Date;
}

/** 配るのに要る情報 */
export interface WorldAssetHead {
    hash: string;
    contentType: WorldAssetContentType;
    byteSize: number;
}

export interface WorldAssetDeps {
    repository: {
        add(
            ownerId: string,
            asset: WorldAssetBlob,
            quotaBytes: number,
        ): Promise<{ status: 'added' | 'exists' } | { status: 'over-quota'; usedBytes: number }>;
        find(ownerId: string, hash: string): Promise<WorldAssetRow | undefined>;
        head(hash: string): Promise<WorldAssetHead | undefined>;
        read(hash: string, offset: number, length: number): Promise<Uint8Array | undefined>;
        remove(ownerId: string, hash: string): Promise<boolean>;
    };
    /** 送られた画像を作り直す（同時に走らせる数の制限込み。混んでいれば JobGateFullError） */
    processImage(
        input: Uint8Array,
        target: { width: number; height: number; fit: 'inside' },
    ): Promise<ProcessImageResult>;
    /** 送られた動画のメタデータを消す（中身の先頭が動画の入れ物のときだけ呼ぶ） */
    processVideo(input: Uint8Array): ProcessVideoResult;
    /** 1 人が置ける合計（管理者の設定） */
    quotaBytes(): Promise<number>;
    publicBaseUrl: string;
}

export type WorldAssetErrorCode = ImageRejectionCode | VideoRejectionCode | 'quota-exceeded' | 'busy' | 'not-found';

type Rejection = { ok: false; status: 400 | 404 | 409 | 413 | 415 | 503; code: WorldAssetErrorCode; error: string };
export type WorldAssetOutcome<T> = { ok: true; value: T } | Rejection;

const REJECTION_STATUS: Record<ImageRejectionCode | VideoRejectionCode, 400 | 413 | 415> = {
    empty: 400,
    'too-large': 413,
    unsupported: 415,
    'too-many-pixels': 400,
    'too-many-frames': 400,
    undecodable: 400,
};

/** 画像として読んだもの（動画の入れ物でなかったもの）は、動画のこともあると伝える */
const IMAGE_MESSAGES: Partial<Record<ImageRejectionCode, string>> = {
    unsupported: 'JPEG・PNG・WebP・GIF・AVIF の画像か、MP4・WebM の動画を選んでください',
    undecodable: '画像・動画として読めません（壊れているか、対応していない形式です）',
};

const rejected = (code: ImageRejectionCode | VideoRejectionCode, error: string): Rejection => ({
    ok: false,
    status: REJECTION_STATUS[code],
    code,
    error,
});

export type WorldAssetService = ReturnType<typeof createWorldAssets>;

export function createWorldAssets(deps: WorldAssetDeps) {
    const toAsset = (row: WorldAssetRow): WorldAsset => ({
        hash: row.hash,
        url: `${deps.publicBaseUrl}${worldAssetPath(row.hash, row.contentType)}`,
        contentType: row.contentType,
        animated: row.animated,
        width: row.width,
        height: row.height,
        bytes: row.byteSize,
        createdAt: row.createdAt.toISOString(),
    });

    /** 置ける形にしたもの。断るなら理由 */
    const prepare = async (input: Uint8Array): Promise<WorldAssetBlob | Rejection> => {
        if (videoContainerOf(input)) {
            const video = deps.processVideo(input);
            if (!video.ok) return rejected(video.code, video.message);
            return { ...video.video, animated: false };
        }
        const image = await deps
            .processImage(input, { width: WORLD_ASSET_MAX_EDGE, height: WORLD_ASSET_MAX_EDGE, fit: 'inside' })
            .catch((error: unknown) => {
                if (error instanceof JobGateFullError) return null;
                throw error;
            });
        if (!image) {
            return {
                ok: false,
                status: 503,
                code: 'busy',
                error: '画像の処理が混み合っています。少し待ってから試してください',
            };
        }
        if (!image.ok) return rejected(image.code, IMAGE_MESSAGES[image.code] ?? image.message);
        return { ...image.image, contentType: 'image/webp' };
    };

    return {
        async upload(ownerId: string, input: Uint8Array): Promise<WorldAssetOutcome<WorldAsset>> {
            const asset = await prepare(input);
            if ('ok' in asset) return asset;
            const quotaBytes = await deps.quotaBytes();
            const added = await deps.repository.add(ownerId, asset, quotaBytes);
            if (added.status === 'over-quota') {
                return {
                    ok: false,
                    status: 409,
                    code: 'quota-exceeded',
                    error: `ファイルは 1 人 ${formatBytes(quotaBytes)} まで置けます。今 ${formatBytes(added.usedBytes)} 使っていて、このファイル（${formatBytes(asset.bytes.byteLength)}）は入りません。設定の「ストレージ」で使っていないファイルを消してから試してください`,
                };
            }
            const row = await deps.repository.find(ownerId, asset.hash);
            if (!row) return { ok: false, status: 404, code: 'not-found', error: 'ファイルが見つかりません' };
            return { ok: true, value: toAsset(row) };
        },

        async remove(ownerId: string, hash: string): Promise<WorldAssetOutcome<null>> {
            return (await deps.repository.remove(ownerId, hash))
                ? { ok: true, value: null }
                : { ok: false, status: 404, code: 'not-found', error: 'ファイルが見つかりません' };
        },

        /** 配る素材の形式と大きさ */
        head(hash: string): Promise<WorldAssetHead | undefined> {
            return deps.repository.head(hash);
        },

        /** 中身の一部（Range・分けて送るとき） */
        read(hash: string, offset: number, length: number): Promise<Uint8Array | undefined> {
            return deps.repository.read(hash, offset, length);
        },
    };
}
