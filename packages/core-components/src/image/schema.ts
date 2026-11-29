import { z } from 'zod';
import { assetKindOf, assetRefPath } from '../assetRef.js';
import { FeedBindingShape } from '../feed.js';

/** 画像を枠にどう収めるか。contain は全体を見せ、cover は枠を埋めて端を切り、fill は縦横を枠に合わせて伸ばす。 */
export const IMAGE_FITS = ['contain', 'cover', 'fill'] as const;

/**
 * 置いた画像の動き（決まった見本から選ぶだけ）。sway はゆれる（根元を軸に左右）、float はふわふわ（上下）、
 * breathe は呼吸（わずかに大きく）、flicker はゆらめき（灯り・火の明るさ）。
 */
export const IMAGE_MOTIONS = ['none', 'sway', 'float', 'breathe', 'flicker'] as const;

export const IMAGE_SRC_MAX_LENGTH = 2048;
export const IMAGE_ALT_MAX_LENGTH = 200;

const HttpUrl = z.url({ protocol: /^https?$/ });
const isImageRef = (value: string): boolean => {
    const path = assetRefPath(value);
    return path !== null && assetKindOf(path) === 'image';
};

/**
 * `core:image` の data。ワールドに置く画像（絵・写真・看板の絵など）。src は http(s) の URL
 * （このサーバーに上げた画像か、外のサイトの画像）か、ワールドに含めた画像（`asset:<パス>`）。
 * 空なら何も描かない（エディタで置いた直後）。未知キーは拒否する。
 */
export const ImageDataSchema = z
    .object({
        src: z
            .string()
            .trim()
            .max(IMAGE_SRC_MAX_LENGTH)
            .refine(
                (value) => value === '' || HttpUrl.safeParse(value).success || isImageRef(value),
                'http(s) の URL か、ワールドに含めた画像（asset:<パス>）を入れてください',
            )
            .default(''),
        fit: z.enum(IMAGE_FITS).default('contain'),
        /** 画像の説明（読み上げ・読み込めないときに出す） */
        alt: z.string().max(IMAGE_ALT_MAX_LENGTH).default(''),
        motion: z.enum(IMAGE_MOTIONS).default('none'),
        /** フィードの部品を指すと、src の代わりにその何件目かの画像（インスタンスならワールドのサムネイル）を描く */
        ...FeedBindingShape,
    })
    .strict();
