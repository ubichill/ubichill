import type { WorldAssetContentType } from '@ubichill/shared';
import { boolean, customType, index, integer, pgTable, primaryKey, text, timestamp } from 'drizzle-orm/pg-core';
import { users } from './users';

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
    dataType: () => 'bytea',
});

/**
 * ワールドの作者が上げた素材（サーバーで作り直した WebP の画像・動く画像と、メタデータを消した MP4・WebM の動画。core:image・背景に使う）。
 * プロフィール画像と同じく中身を DB に置く。URL は中身のハッシュで決まり、だれが上げても同じ素材は同じ URL になる。
 * 持ち主ごとに合計の大きさの上限を掛ける（画像と動画で分けない）。
 * bytes は圧縮しない保存（STORAGE EXTERNAL。マイグレーション 0051）にして、動画の Range で要る範囲だけを読む。
 */
export const worldAssets = pgTable(
    'world_assets',
    {
        ownerId: text('owner_id')
            .notNull()
            .references(() => users.id, { onDelete: 'cascade' }),
        /** 中身の SHA-256（base64url）。配信する URL に入れる */
        hash: text('hash').notNull(),
        bytes: bytea('bytes').notNull(),
        byteSize: integer('byte_size').notNull(),
        /** 既定値は、0051 を当てた後もローリング更新の間は古い pod が列を書かずに足すため（次の版で外す） */
        contentType: text('content_type').$type<WorldAssetContentType>().notNull().default('image/webp'),
        /** コマが 2 つ以上ある画像 */
        animated: boolean('animated').notNull().default(false),
        width: integer('width').notNull(),
        height: integer('height').notNull(),
        createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    },
    (table) => [
        primaryKey({ columns: [table.ownerId, table.hash] }),
        index('world_assets_hash_idx').on(table.hash),
        // 設定の「ストレージ」の一覧（持ち主ごとに新しい順のページ）
        index('world_assets_owner_created_idx').on(table.ownerId, table.createdAt, table.hash),
    ],
);
