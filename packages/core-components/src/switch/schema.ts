import { z } from 'zod';
import { EntityIdRef } from '../entityRef.js';

export const SWITCH_LABEL_MAX_LENGTH = 60;
export const SWITCH_MAX_TARGETS = 32;

/**
 * `core:switch` の data。押すと、対象の Entity（とその子）の見える・見えないを、部屋の全員で切り替える。
 * 自分では描かず、同じ Entity のボタンにした UI で押す。切り替えるのはインスタンス（Go）で、クライアントは押したことを伝えるだけ。
 */
export const SwitchDataSchema = z
    .object({
        targets: z
            .array(EntityIdRef.refine((id) => id !== '', '対象を選んでください'))
            .max(SWITCH_MAX_TARGETS)
            .default([]),
        /** 読み上げの名前（ボタンにした UI のテキストが空のとき） */
        label: z.string().max(SWITCH_LABEL_MAX_LENGTH).default(''),
    })
    .strict();
