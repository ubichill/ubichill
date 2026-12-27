import { z } from 'zod';

export const REMIX_LABEL_MAX_LENGTH = 60;

/**
 * `core:remix` の data。押すと、続きの編集か新しいリミックスを選べる。
 * 行き先を書く項目は無い（ほかのワールドのコピーは勧められない）。作者がこの部品を置くことが、コピーを勧める印になる。
 */
export const RemixDataSchema = z
    .object({
        /** ボタンに出す文字（空なら「リミックス」）。UI のボタンで動かすときは、ボタンの読み上げに使う */
        label: z.string().max(REMIX_LABEL_MAX_LENGTH).default(''),
    })
    .strict();
