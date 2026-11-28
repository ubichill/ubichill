/**
 * 送られた動画を、配ってよい形（位置情報などのメタデータを消した MP4・WebM）にする。変換はしない。
 * 形式は中身の先頭で決める（拡張子・Content-Type は見ない）。重い処理は無いので、そのまま呼んでよい。
 */
import { createHash } from 'node:crypto';
import { formatBytes } from '@ubichill/shared';
import { applyEdits } from './byteEdits';
import { isIsoBmffVideo, scanMp4, type VideoScan } from './mp4';
import { isEbml, scanWebm } from './webm';

export type VideoContentType = 'video/mp4' | 'video/webm';

export interface ProcessedVideo {
    hash: string;
    contentType: VideoContentType;
    bytes: Uint8Array;
    width: number;
    height: number;
}

export type VideoRejectionCode = 'too-large' | 'unsupported' | 'undecodable';

export type ProcessVideoResult =
    | { ok: true; video: ProcessedVideo }
    | { ok: false; code: VideoRejectionCode; message: string };

/** 動画の入れ物（MP4 系・EBML）か。HEIF・AVIF の画像は入らない（画像として作り直す） */
export function videoContainerOf(bytes: Uint8Array): VideoContentType | null {
    if (isEbml(bytes)) return 'video/webm';
    return isIsoBmffVideo(bytes) ? 'video/mp4' : null;
}

/** {@link videoContainerOf} が null でない入力を受ける */
export function processVideo(input: Uint8Array, limits: { maxBytes: number }): ProcessVideoResult {
    if (input.byteLength > limits.maxBytes) {
        return { ok: false, code: 'too-large', message: `動画は ${formatBytes(limits.maxBytes)} までです` };
    }
    const contentType = videoContainerOf(input);
    if (!contentType) return { ok: false, code: 'unsupported', message: 'MP4・WebM の動画を選んでください' };
    const scan: VideoScan = contentType === 'video/webm' ? scanWebm(input) : scanMp4(input);
    if (!scan.ok) return { ok: false, code: scan.code, message: scan.message };
    const bytes = applyEdits(input, scan.edits);
    return {
        ok: true,
        video: {
            hash: createHash('sha256').update(bytes).digest('base64url'),
            contentType,
            bytes,
            width: scan.width,
            height: scan.height,
        },
    };
}
