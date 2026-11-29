import { createHash } from 'node:crypto';
import { crc32, deflateSync } from 'node:zlib';

/**
 * ドライブに上げる小さな画像・動画をコードで作る（ffmpeg も画像のファイルも要らず、同じ入力からいつも同じバイト列になる）。
 */

const encoder = new TextEncoder();

export function concatBytes(parts: readonly (Uint8Array | readonly number[])[]): Uint8Array<ArrayBuffer> {
    const arrays = parts.map((part) => (part instanceof Uint8Array ? part : Uint8Array.from(part)));
    const out = new Uint8Array(arrays.reduce((sum, array) => sum + array.length, 0));
    arrays.reduce((at, array) => {
        out.set(array, at);
        return at + array.length;
    }, 0);
    return out;
}

const u32 = (n: number): number[] => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];

// ---- PNG ----

export const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;

function pngChunk(type: string, data: Uint8Array): Uint8Array {
    const typed = concatBytes([encoder.encode(type), data]);
    return concatBytes([u32(data.length), typed, u32(crc32(typed))]);
}

/** 縦横のグラデーションの RGB の PNG（フィルタなし）。 */
export function gradientPng(width: number, height: number): Uint8Array<ArrayBuffer> {
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
        throw new RangeError(`PNG の大きさは 1 以上の整数にしてください: ${width}x${height}`);
    }
    const header = concatBytes([u32(width), u32(height), [8, 2, 0, 0, 0]]);
    const rows = Array.from({ length: height }, (_, y) =>
        concatBytes([
            [0],
            Array.from({ length: width }, (_, x) => [
                Math.round((x / Math.max(1, width - 1)) * 255),
                Math.round((y / Math.max(1, height - 1)) * 255),
                128,
            ]).flat(),
        ]),
    );
    return concatBytes([
        PNG_SIGNATURE,
        pngChunk('IHDR', header),
        pngChunk('IDAT', deflateSync(concatBytes(rows))),
        pngChunk('IEND', new Uint8Array()),
    ]);
}

// ---- WebM（EBML） ----

export const EBML_MAGIC = [0x1a, 0x45, 0xdf, 0xa3] as const;

/** 要素の大きさ（EBML の可変長の整数）。収まる一番短い形で書く（2^53 以上は数として正しく持てないので断る） */
export function ebmlSize(size: number): number[] {
    const length = [1, 2, 3, 4, 5, 6, 7, 8].find((n) => size <= 2 ** (7 * n) - 2);
    if (!Number.isSafeInteger(size) || size < 0 || length === undefined)
        throw new RangeError(`書けない大きさ: ${size}`);
    const digits = Array.from({ length }, (_, n) => Math.floor(size / 256 ** (length - 1 - n)) % 256);
    return [(digits[0] ?? 0) | (0x80 >> (length - 1)), ...digits.slice(1)];
}

const element = (id: readonly number[], body: Uint8Array | readonly number[]): Uint8Array => {
    const bytes = body instanceof Uint8Array ? body : Uint8Array.from(body);
    return concatBytes([id, ebmlSize(bytes.length), bytes]);
};
const uintElement = (id: readonly number[], value: number): Uint8Array => {
    const digits = Array.from({ length: 4 }, (_, n) => (value >>> (8 * (3 - n))) & 255);
    const first = digits.findIndex((digit) => digit !== 0);
    return element(id, digits.slice(first < 0 ? 3 : first));
};
const textElement = (id: readonly number[], text: string): Uint8Array => element(id, encoder.encode(text));

/**
 * 映像のトラック（VP8）が 1 本ある WebM の入れ物。コマ（Cluster）は無い（サーバーは入れ物の形とトラックの種類だけを確かめる）。
 * Info の Title に title を書く（サーバーが消すはずのメタデータ）。
 */
export function minimalWebm({
    width,
    height,
    title,
}: {
    width: number;
    height: number;
    title: string;
}): Uint8Array<ArrayBuffer> {
    const header = element(EBML_MAGIC, [
        ...uintElement([0x42, 0x86], 1),
        ...uintElement([0x42, 0xf7], 1),
        ...uintElement([0x42, 0xf2], 4),
        ...uintElement([0x42, 0xf3], 8),
        ...textElement([0x42, 0x82], 'webm'),
        ...uintElement([0x42, 0x87], 4),
        ...uintElement([0x42, 0x85], 2),
    ]);
    const info = element(
        [0x15, 0x49, 0xa9, 0x66],
        concatBytes([
            uintElement([0x2a, 0xd7, 0xb1], 1_000_000),
            textElement([0x4d, 0x80], 'ubichill-smoke'),
            textElement([0x57, 0x41], 'ubichill-smoke'),
            textElement([0x7b, 0xa9], title),
        ]),
    );
    const video = element([0xe0], concatBytes([uintElement([0xb0], width), uintElement([0xba], height)]));
    const track = element(
        [0xae],
        concatBytes([
            uintElement([0xd7], 1),
            uintElement([0x73, 0xc5], 1),
            uintElement([0x83], 1),
            textElement([0x86], 'V_VP8'),
            video,
        ]),
    );
    const tracks = element([0x16, 0x54, 0xae, 0x6b], track);
    return concatBytes([header, element([0x18, 0x53, 0x80, 0x67], concatBytes([info, tracks]))]);
}

// ---- 読む側 ----

export function startsWith(bytes: Uint8Array, prefix: readonly number[]): boolean {
    return prefix.length <= bytes.length && prefix.every((byte, index) => bytes[index] === byte);
}

/** RIFF....WEBP の頭か */
export function isWebp(bytes: Uint8Array): boolean {
    return startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && containsAt(bytes, 8, 'WEBP');
}

export function containsText(bytes: Uint8Array, text: string): boolean {
    return Buffer.from(bytes).includes(Buffer.from(text));
}

function containsAt(bytes: Uint8Array, at: number, text: string): boolean {
    return Buffer.from(bytes.subarray(at, at + text.length)).toString('latin1') === text;
}

/** 中身の SHA-256 の base64url（ドライブの素材の URL のハッシュと同じ書き方） */
export function sha256Base64Url(bytes: Uint8Array): string {
    return createHash('sha256').update(bytes).digest('base64url');
}
