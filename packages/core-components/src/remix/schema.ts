import { z } from 'zod';

export const REMIX_LABEL_MAX_LENGTH = 60;

/**
 * `core:remix` の data。押すと、このワールドのコピーを、押した人の新しいワールドとして編集画面で開く（元のワールドは変わらない）。
 * 行き先を書く項目は無い（ほかのワールドのコピーは勧められない）。作者がこの部品を置くことが、コピーを勧める印になる。
 */
export const RemixDataSchema = z
    .object({
        /** ボタンに出す文字（空なら「コピーして編集」）。UI のボタンで動かすときは、ボタンの読み上げに使う */
        label: z.string().max(REMIX_LABEL_MAX_LENGTH).default(''),
    })
    .strict();
