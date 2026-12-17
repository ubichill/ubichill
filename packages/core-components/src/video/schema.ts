import { z } from 'zod';
import { assetKindOf, assetRefPath } from '../assetRef.js';

/** 動画を枠にどう収めるか。contain は全体を見せ（余りは黒）、cover は枠を埋めて端を切る。 */
export const VIDEO_FITS = ['contain', 'cover'] as const;

export const VIDEO_SRC_MAX_LENGTH = 2048;

const HttpUrl = z.url({ protocol: /^https?$/ });
const isVideoRef = (value: string): boolean => {
    const path = assetRefPath(value);
    return path !== null && assetKindOf(path) === 'video';
};

/** 動画のファイルではなくページを返すサイト。`<video>` では流せないので、書いたときに動画プレイヤー（mod）へ案内する */
const VideoPageUrl = z.url({ hostname: /(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com)\.?$/i });

/** YouTube などの動画のサイトのページの URL か（ホストは URL の標準の解析で取る） */
export function isVideoPageUrl(value: string): boolean {
    return VideoPageUrl.safeParse(value.trim()).success;
}

/**
 * 書くときに知らせる src の問題（エディタ・CLI の公開）。読む側の schema では断らない
 * （サイトを足したとき、それまで読めたワールドが読めなくなるため）。無ければ null。
 */
export function videoSrcProblem(src: unknown): string | null {
    return typeof src === 'string' && isVideoPageUrl(src)
        ? 'YouTube などのページは流せません。動画プレイヤー（mod）を使ってください'
        : null;
}

/**
 * `core:video` の data。ワールドに置く動画のファイル。src は http(s) の URL（このサーバーに上げた動画か、外のサイトの
 * 動画のファイル）か、ワールドに含めた動画（`asset:<パス>`）。YouTube などの動画のサイトのページは流せない（mod の動画プレイヤーを使う。
 * 知らせるのは書く側の {@link videoSrcProblem}）。
 * 部屋に入ると流れ始め、見る人ごとに流れる（部屋の全員で位置をそろえない）。空なら何も描かない（エディタで置いた直後）。
 */
export const VideoDataSchema = z
    .object({
        src: z
            .string()
            .trim()
            .max(VIDEO_SRC_MAX_LENGTH)
            .refine(
                (value) => value === '' || HttpUrl.safeParse(value).success || isVideoRef(value),
                'http(s) の URL か、ワールドに含めた動画（asset:<パス>）を入れてください',
            )
            .default(''),
        fit: z.enum(VIDEO_FITS).default('contain'),
        /** 最後まで流れたら最初に戻る */
        loop: z.boolean().default(true),
        /** 音を出す。ブラウザは操作の前に音を出させないので、部屋で最初に操作するまでは音なしで流れる */
        sound: z.boolean().default(false),
    })
    .strict();
