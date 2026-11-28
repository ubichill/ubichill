import { createHash } from 'node:crypto';
import {
    PROFILE_IMAGE_CONTENT_TYPE,
    PROFILE_IMAGE_MAX_BYTES,
    PROFILE_IMAGE_MAX_PIXELS,
    PROFILE_IMAGE_SIZES,
    type ProfileImageKind,
} from '@ubichill/shared';
import type { ImageCodec, RenderTarget } from './imageCodec';

/** 受け付ける形式。SVG（外部参照・スクリプト）・TIFF・PDF など、アイコンに要らない読み込み口は開けない。 */
const ACCEPTED_FORMATS: ReadonlySet<string> = new Set(['jpeg', 'png', 'webp', 'gif', 'heif']);

export interface ProcessedImage {
    /** 中身の SHA-256（base64url）。配信する URL に入れる */
    hash: string;
    contentType: typeof PROFILE_IMAGE_CONTENT_TYPE | 'image/png';
    bytes: Uint8Array;
    /** 1 コマの大きさ */
    width: number;
    height: number;
    /** コマを保った動く画像にした（limits.animation を渡したときだけ true になる） */
    animated: boolean;
}

export type ImageRejectionCode =
    | 'empty'
    | 'too-large'
    | 'unsupported'
    | 'too-many-pixels'
    | 'too-many-frames'
    | 'undecodable';

export type ProcessImageResult =
    | { ok: true; image: ProcessedImage }
    | { ok: false; code: ImageRejectionCode; message: string };

export interface ProcessImageLimits {
    maxBytes: number;
    /** 止まった画像（動く画像は最初のコマ）の画素数 */
    maxPixels: number;
    /** 渡せば動く画像のコマを保つ。コマ数と、全部のコマを合わせた画素数の上限 */
    animation?: { maxFrames: number; maxPixels: number };
}

const DEFAULT_LIMITS: ProcessImageLimits = { maxBytes: PROFILE_IMAGE_MAX_BYTES, maxPixels: PROFILE_IMAGE_MAX_PIXELS };

const reject = (code: ImageRejectionCode, message: string): ProcessImageResult => ({ ok: false, code, message });

export const imageHashOf = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('base64url');

/** プロフィールの画像（アイコン・ヘッダー）。決まった大きさに切り抜く。 */
export function processProfileImage(
    input: Uint8Array,
    kind: ProfileImageKind,
    codec: ImageCodec,
    limits: ProcessImageLimits = DEFAULT_LIMITS,
): Promise<ProcessImageResult> {
    return processImage(input, PROFILE_IMAGE_SIZES[kind], codec, limits);
}

/**
 * 送られた画像を、配信してよい形（向きを直し・メタデータを消した WebP か PNG）に作り直す。
 * 送られたバイト列はそのまま配らない（位置情報などの EXIF・細工したファイルを他人に渡さない）。
 * limits.animation があれば、動く画像（GIF・動く WebP）はコマを保った動く WebP にする。
 */
export async function processImage(
    input: Uint8Array,
    target: RenderTarget,
    codec: ImageCodec,
    limits: ProcessImageLimits,
): Promise<ProcessImageResult> {
    if (input.byteLength === 0) return reject('empty', '画像が空です');
    if (input.byteLength > limits.maxBytes) {
        return reject('too-large', `画像は ${Math.floor(limits.maxBytes / 1024 / 1024)} MB までです`);
    }
    const probe = await codec.probe(input);
    if (!probe) return reject('undecodable', '画像として読めません');
    if (!ACCEPTED_FORMATS.has(probe.format)) {
        return reject('unsupported', 'JPEG・PNG・WebP・GIF・AVIF の画像を選んでください');
    }
    const animation = limits.animation && probe.frames > 1 && target.format !== 'png' ? limits.animation : null;
    if (animation && probe.frames > animation.maxFrames) {
        return reject(
            'too-many-frames',
            `動く画像のコマは ${animation.maxFrames} までです。コマを減らしてから選んでください`,
        );
    }
    if (animation && probe.width * probe.height * probe.frames > animation.maxPixels) {
        return reject(
            'too-many-pixels',
            '動く画像が大きすぎます（コマの数 × 画素数）。小さくするか、コマを減らしてから選んでください',
        );
    }
    if (!animation && probe.width * probe.height > limits.maxPixels) {
        return reject('too-many-pixels', '画像の画素数が多すぎます。小さくしてから選んでください');
    }
    const rendered = await codec.render(input, animation ? { ...target, animated: true } : target).catch(() => null);
    if (!rendered) return reject('undecodable', '画像として読めません（壊れているか、対応していない形式です）');
    return {
        ok: true,
        image: {
            hash: imageHashOf(rendered.bytes),
            contentType: target.format === 'png' ? 'image/png' : PROFILE_IMAGE_CONTENT_TYPE,
            bytes: rendered.bytes,
            width: rendered.width,
            height: rendered.height,
            animated: rendered.frames > 1,
        },
    };
}
