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
const VIDEO_PAGE_HOSTS = /(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com)$/i;

/** URL のホスト（小文字）。URL の形でなければ null（このパッケージは DOM・Node の URL を使えない） */
const hostOf = (value: string): string | null =>
    /^[a-z][a-z0-9+.-]*:\/\/(?:[^/?#@]*@)?([^/?#:]+)/i.exec(value.trim())?.[1]?.toLowerCase() ?? null;

/** YouTube などの動画のサイトのページの URL か */
export function isVideoPageUrl(value: string): boolean {
    const host = hostOf(value);
    return host !== null && VIDEO_PAGE_HOSTS.test(host);
}

/**
 * `core:video` の data。ワールドに置く動画のファイル。src は http(s) の URL（このサーバーに上げた動画か、外のサイトの
 * 動画のファイル）か、ワールドに含めた動画（`asset:<パス>`）。YouTube などの動画のサイトのページは流せない（mod の動画プレイヤーを使う）。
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
            .refine((value) => !isVideoPageUrl(value), 'YouTube は流せません。動画プレイヤー（mod）を使ってください')
            .default(''),
        fit: z.enum(VIDEO_FITS).default('contain'),
        /** 最後まで流れたら最初に戻る */
        loop: z.boolean().default(true),
        /** 音を出す。ブラウザは操作の前に音を出させないので、部屋で最初に操作するまでは音なしで流れる */
        sound: z.boolean().default(false),
    })
    .strict();
