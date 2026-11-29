/**
 * 送られた動画を、配ってよい形（位置情報などのメタデータを消した MP4・WebM）にする。変換はしない。
 * 形式は中身の先頭で決める（拡張子・Content-Type は見ない）。検査は同期で、箱・要素の数の上限で時間とメモリを抑えてある
 * （同時に何本も走らせないのは呼ぶ側。worldAssets.ts の videoGate）。
 */
import { createHash } from 'node:crypto';
import { formatBytes } from '@ubichill/shared';
import { applyEdits } from './byteEdits';
import { ftypBrands, hasImageBrand, scanMp4, type VideoScan } from './mp4';
import { isEbml, scanWebm } from './webm';

export type VideoContentType = 'video/mp4' | 'video/webm';

/** 先頭から分かった動画の入れ物。MP4 は ftyp の印を 1 回だけ読んで持ち回る */
export type VideoSniff =
    | { contentType: 'video/webm' }
    | { contentType: 'video/mp4'; brands: readonly string[] | 'too-many' };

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
export function sniffVideo(bytes: Uint8Array): VideoSniff | null {
    if (isEbml(bytes)) return { contentType: 'video/webm' };
    const brands = ftypBrands(bytes);
    if (brands === null || (brands !== 'too-many' && hasImageBrand(brands))) return null;
    return { contentType: 'video/mp4', brands };
}

/** {@link sniffVideo} が動画とした入力のメタデータを消す */
export function processVideo(input: Uint8Array, sniff: VideoSniff, limits: { maxBytes: number }): ProcessVideoResult {
    if (input.byteLength > limits.maxBytes) {
        return { ok: false, code: 'too-large', message: `動画は ${formatBytes(limits.maxBytes)} までです` };
    }
    const scan: VideoScan = sniff.contentType === 'video/webm' ? scanWebm(input) : scanMp4(input, sniff.brands);
    if (!scan.ok) return { ok: false, code: scan.code, message: scan.message };
    const bytes = applyEdits(input, scan.edits);
    return {
        ok: true,
        video: {
            hash: createHash('sha256').update(bytes).digest('base64url'),
            contentType: sniff.contentType,
            bytes,
            width: scan.width,
            height: scan.height,
        },
    };
}
