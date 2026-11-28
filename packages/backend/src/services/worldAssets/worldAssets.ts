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
import { type JobGate, JobGateFullError } from '../../utils/jobGate';
import type { ImageRejectionCode, ProcessImageResult } from '../profiles/images/processImage';
import { type ProcessVideoResult, sniffVideo, type VideoRejectionCode, type VideoSniff } from './video/processVideo';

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
        usageOf(ownerId: string): Promise<{ bytes: number }>;
    };
    /** 送られた画像を作り直す（同時に走らせる数の制限込み。混んでいれば JobGateFullError） */
    processImage(
        input: Uint8Array,
        target: { width: number; height: number; fit: 'inside' },
    ): Promise<ProcessImageResult>;
    /** 送られた動画のメタデータを消す（中身の先頭が動画の入れ物のときだけ呼ぶ） */
    processVideo(input: Uint8Array, sniff: VideoSniff): ProcessVideoResult;
    /**
     * 動画を検査して DB に書くまでを 1 本ずつにする（混んでいれば JobGateFullError）。検査は同期でイベントループを止め、
     * 消した写しと DB へ送る 16 進の文字列で 1 本あたり数百 MB を使うので、重ねない
     */
    videoGate: Pick<JobGate, 'run'>;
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

    const busy = (what: string): Rejection => ({
        ok: false,
        status: 503,
        code: 'busy',
        error: `${what}の処理が混み合っています。少し待ってから試してください`,
    });
    const overQuota = (quotaBytes: number, usedBytes: number, bytes: number): Rejection => ({
        ok: false,
        status: 409,
        code: 'quota-exceeded',
        error: `ファイルは 1 人 ${formatBytes(quotaBytes)} まで置けます。今 ${formatBytes(usedBytes)} 使っていて、このファイル（${formatBytes(bytes)}）は入りません。設定の「ストレージ」で使っていないファイルを消してから試してください`,
    });
    const whenBusy =
        (rejection: Rejection) =>
        (error: unknown): Rejection => {
            if (error instanceof JobGateFullError) return rejection;
            throw error;
        };

    /** 容量の内なら置いて、置いたもの（同じものを上げ直したときも）を返す */
    const store = async (ownerId: string, asset: WorldAssetBlob): Promise<WorldAssetOutcome<WorldAsset>> => {
        const quotaBytes = await deps.quotaBytes();
        const added = await deps.repository.add(ownerId, asset, quotaBytes);
        if (added.status === 'over-quota') return overQuota(quotaBytes, added.usedBytes, asset.bytes.byteLength);
        const row = await deps.repository.find(ownerId, asset.hash);
        if (!row) return { ok: false, status: 404, code: 'not-found', error: 'ファイルが見つかりません' };
        return { ok: true, value: toAsset(row) };
    };

    const uploadVideo = (ownerId: string, input: Uint8Array, sniff: VideoSniff) =>
        deps.videoGate
            .run(async (): Promise<WorldAssetOutcome<WorldAsset>> => {
                const video = deps.processVideo(input, sniff);
                if (!video.ok) return rejected(video.code, video.message);
                return store(ownerId, { ...video.video, animated: false });
            })
            .catch(whenBusy(busy('動画')));

    const uploadImage = async (ownerId: string, input: Uint8Array): Promise<WorldAssetOutcome<WorldAsset>> => {
        const image = await deps
            .processImage(input, { width: WORLD_ASSET_MAX_EDGE, height: WORLD_ASSET_MAX_EDGE, fit: 'inside' })
            .catch(whenBusy(busy('画像')));
        // 混んでいたときの断り（状態コードを持つのはこちらだけ）
        if ('status' in image) return image;
        if (!image.ok) return rejected(image.code, IMAGE_MESSAGES[image.code] ?? image.message);
        return store(ownerId, { ...image.image, contentType: 'image/webp' });
    };

    return {
        /** 形式は中身の先頭で 1 回だけ決める（動画の入れ物なら動画、そうでなければ画像として作り直す） */
        upload(ownerId: string, input: Uint8Array): Promise<WorldAssetOutcome<WorldAsset>> {
            const sniff = sniffVideo(input);
            return sniff ? uploadVideo(ownerId, input, sniff) : uploadImage(ownerId, input);
        },

        /**
         * 本文を読む前に、送ると言っている大きさ（動画はそのままの大きさで置く）で容量に入らないと分かれば断る。
         * 画像は作り直すと小さくなるので数えない。同じ動画の上げ直し（容量を数えない）もここでは断る（まれなので）。
         */
        async admit(ownerId: string, declared: { bytes: number; video: boolean }): Promise<WorldAssetOutcome<null>> {
            if (!declared.video) return { ok: true, value: null };
            const [quotaBytes, usage] = await Promise.all([deps.quotaBytes(), deps.repository.usageOf(ownerId)]);
            return usage.bytes + declared.bytes > quotaBytes
                ? overQuota(quotaBytes, usage.bytes, declared.bytes)
                : { ok: true, value: null };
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
