import { WORLD_ASSET_REFERENCE_PATTERN, type WorldAssetContentType } from '@ubichill/shared';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '../index';
import { userSettings, worldAssets, worldDrafts, worlds, worldVersions } from '../schema';
import { lockWorldAssetReferences } from './worldAssetReferenceLock';

export interface WorldAssetBlob {
    hash: string;
    bytes: Uint8Array;
    contentType: WorldAssetContentType;
    animated: boolean;
    width: number;
    height: number;
}

export interface WorldAssetRecord {
    hash: string;
    contentType: WorldAssetContentType;
    animated: boolean;
    width: number;
    height: number;
    byteSize: number;
    createdAt: Date;
}

/** 配るのに要る情報（中身は読まない） */
export interface WorldAssetHead {
    hash: string;
    contentType: WorldAssetContentType;
    byteSize: number;
}

/** 一覧の続きの位置（created_at のマイクロ秒と、同じ時刻の中のハッシュ） */
export interface WorldAssetCursor {
    createdAtMicros: number;
    hash: string;
}

/** 自分のワールドのうち、素材を使っているもの */
export interface WorldAssetUse {
    worldId: string;
    worldName: string;
}

export type AddWorldAssetOutcome =
    | { status: 'added' | 'exists' }
    /** usedBytes は今置いている合計 */
    | { status: 'over-quota'; usedBytes: number };

export interface RemovedWorldAsset {
    ownerId: string;
    hash: string;
    byteSize: number;
}

const metadata = {
    hash: worldAssets.hash,
    contentType: worldAssets.contentType,
    animated: worldAssets.animated,
    width: worldAssets.width,
    height: worldAssets.height,
    byteSize: worldAssets.byteSize,
    createdAt: worldAssets.createdAt,
};

/** ワールドの作者が上げた素材（画像・動く画像・動画）。 */
export const worldAssetRepository = {
    /**
     * 上限の内なら足す。同じ人が同じ素材を上げ直したときは数えず、created_at だけ今にする
     * （使われていない素材の掃除の猶予を数え直す。上げ直してまだ保存していない素材を消さない）。
     * 同じ人の同時のアップロードで上限（合計のバイト数）を越えないよう、持ち主ごとに順番に数える。
     */
    async add(ownerId: string, asset: WorldAssetBlob, quotaBytes: number): Promise<AddWorldAssetOutcome> {
        return db.transaction(async (tx) => {
            await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`world-assets:${ownerId}`}, 0))`);
            // 掃除が同じ行を消している途中なら、消し終わるのを待って 0 行になり、下で足し直す
            const [existing] = await tx
                .update(worldAssets)
                .set({ createdAt: sql`now()` })
                .where(and(eq(worldAssets.ownerId, ownerId), eq(worldAssets.hash, asset.hash)))
                .returning({ hash: worldAssets.hash });
            if (existing) return { status: 'exists' };
            const [usage] = await tx
                .select({ bytes: sql<string>`coalesce(sum(${worldAssets.byteSize}), 0)::bigint` })
                .from(worldAssets)
                .where(eq(worldAssets.ownerId, ownerId));
            const usedBytes = Number(usage?.bytes ?? 0);
            if (usedBytes + asset.bytes.byteLength > quotaBytes) return { status: 'over-quota', usedBytes };
            await tx.insert(worldAssets).values({
                ownerId,
                hash: asset.hash,
                bytes: Buffer.from(asset.bytes.buffer, asset.bytes.byteOffset, asset.bytes.byteLength),
                byteSize: asset.bytes.byteLength,
                contentType: asset.contentType,
                animated: asset.animated,
                width: asset.width,
                height: asset.height,
            });
            return { status: 'added' };
        });
    },

    /** 配る素材の形式と大きさ（だれが上げたものでも、同じハッシュなら同じ中身）。 */
    async head(hash: string): Promise<WorldAssetHead | undefined> {
        const [row] = await db
            .select({ hash: worldAssets.hash, contentType: worldAssets.contentType, byteSize: worldAssets.byteSize })
            .from(worldAssets)
            .where(eq(worldAssets.hash, hash))
            .limit(1);
        return row;
    },

    /**
     * 中身の offset バイト目から length バイト（終わりを越える分は返さない）。無ければ undefined。
     * bytes は圧縮しない保存なので、Postgres は要る範囲の TOAST だけを読む。
     */
    async read(hash: string, offset: number, length: number): Promise<Uint8Array | undefined> {
        const [row] = await db
            .select({ part: sql<Buffer>`substring(${worldAssets.bytes} from ${offset + 1}::int for ${length}::int)` })
            .from(worldAssets)
            .where(eq(worldAssets.hash, hash))
            .limit(1);
        return row ? new Uint8Array(row.part.buffer, row.part.byteOffset, row.part.byteLength) : undefined;
    },

    async find(ownerId: string, hash: string): Promise<WorldAssetRecord | undefined> {
        const [row] = await db
            .select(metadata)
            .from(worldAssets)
            .where(and(eq(worldAssets.ownerId, ownerId), eq(worldAssets.hash, hash)));
        return row;
    },

    /**
     * 持ち主の素材の 1 ページ（新しい順。同じ時刻はハッシュの逆順）と、それを使っている持ち主のワールド（下書き・版のどれかの
     * 定義に出てくるもの）。next は次のページの始まり（無ければ null）。created_at はマイクロ秒まで持つので、続きの位置も
     * マイクロ秒で渡す（ミリ秒の Date にすると、同じミリ秒の素材を飛ばす）。
     * 使っているかの見方は掃除（{@link removeUnreferenced}）と同じ。ほかの人のワールドは見ない。
     */
    async listPageByOwner(
        ownerId: string,
        page: { limit: number; after?: WorldAssetCursor },
    ): Promise<{ rows: Array<WorldAssetRecord & { usedBy: WorldAssetUse[] }>; next: WorldAssetCursor | null }> {
        const after = page.after
            ? sql`(${worldAssets.createdAt}, ${worldAssets.hash}) < (timestamptz 'epoch' + ${page.after.createdAtMicros}::bigint * interval '1 microsecond', ${page.after.hash})`
            : undefined;
        const [rows, uses] = await Promise.all([
            db
                .select({
                    ...metadata,
                    createdAtMicros: sql<string>`(extract(epoch from ${worldAssets.createdAt}) * 1000000)::bigint`,
                })
                .from(worldAssets)
                .where(and(eq(worldAssets.ownerId, ownerId), after))
                .orderBy(desc(worldAssets.createdAt), desc(worldAssets.hash))
                .limit(page.limit + 1),
            db.execute<{ hash: string; world_id: string; world_name: string }>(sql`
                SELECT DISTINCT m[1] AS hash, w.id AS world_id, w.world_name
                FROM ${worlds} w
                CROSS JOIN LATERAL (
                    SELECT d.definition::text AS body FROM ${worldDrafts} d WHERE d.world_id = w.id
                    UNION ALL
                    SELECT v.definition::text AS body FROM ${worldVersions} v WHERE v.world_id = w.id
                ) defs
                CROSS JOIN LATERAL regexp_matches(defs.body, ${WORLD_ASSET_REFERENCE_PATTERN}, 'g') AS m
                WHERE w.author_id = ${ownerId}
                ORDER BY w.world_name`),
        ]);
        const byHash = Map.groupBy(uses, (use) => use.hash);
        const shown = rows.slice(0, page.limit);
        const last = shown.at(-1);
        return {
            rows: shown.map(({ createdAtMicros: _, ...row }) => ({
                ...row,
                usedBy: (byHash.get(row.hash) ?? []).map((use) => ({
                    worldId: use.world_id,
                    worldName: use.world_name,
                })),
            })),
            next:
                rows.length > page.limit && last
                    ? { createdAtMicros: Number(last.createdAtMicros), hash: last.hash }
                    : null,
        };
    },

    /** 持ち主が置いている合計と数。 */
    async usageOf(ownerId: string): Promise<{ bytes: number; count: number }> {
        const [row] = await db
            .select({
                bytes: sql<string>`coalesce(sum(${worldAssets.byteSize}), 0)::bigint`,
                count: sql<number>`count(*)::int`,
            })
            .from(worldAssets)
            .where(eq(worldAssets.ownerId, ownerId));
        return { bytes: Number(row?.bytes ?? 0), count: row?.count ?? 0 };
    },

    /** サーバー全体で置いている素材の合計（バイト）。 */
    async totalBytes(): Promise<number> {
        const [row] = await db
            .select({ bytes: sql<string>`coalesce(sum(${worldAssets.byteSize}), 0)::bigint` })
            .from(worldAssets);
        return Number(row?.bytes ?? 0);
    },

    /**
     * created_at が cutoff より前で、このサーバーのどのワールドの定義（下書き・版）にも出てこない素材を limit 個まで消し、
     * 消したものを返す。自動で消すのを止めた人（user_settings.world_asset_auto_cleanup）の素材は消さない。だれのワールドから指されていても残す（複製したワールドはほかの人の素材を指す）。
     * 定義は 1 回だけ読んでハッシュを抜き出す（素材ごとに全部の定義を探すと、素材の数 × 定義の大きさになる）。
     * 拡張子は見ない（ハッシュが定義に出てくれば、どの形式の URL でも使われているとみなす）。
     * 掃除と同時の上げ直し（created_at を今にする）が先に終われば、DELETE が行を読み直して消さない。
     * 定義の保存とは {@link lockWorldAssetReferences} で順番にする（1 回の間、保存を待たせる）。
     * DELETE のスナップショットをロックの後に取るため READ COMMITTED に固定する（REPEATABLE READ だと最初の文で決まり、競合が戻る）。
     */
    async removeUnreferenced(cutoff: Date, limit: number): Promise<RemovedWorldAsset[]> {
        return db.transaction(
            async (tx) => {
                await lockWorldAssetReferences(tx, 'sweep');
                const rows = await tx.execute<{ owner_id: string; hash: string; byte_size: number }>(sql`
                WITH referenced AS MATERIALIZED (
                    SELECT DISTINCT m[1] AS hash
                    FROM (
                        SELECT ${worldDrafts.definition}::text AS body FROM ${worldDrafts}
                        UNION ALL
                        SELECT ${worldVersions.definition}::text AS body FROM ${worldVersions}
                    ) d
                    CROSS JOIN LATERAL regexp_matches(d.body, ${WORLD_ASSET_REFERENCE_PATTERN}, 'g') AS m
                ),
                doomed AS (
                    SELECT a.owner_id, a.hash FROM ${worldAssets} a
                    WHERE a.created_at < ${cutoff.toISOString()}::timestamptz
                      AND NOT EXISTS (SELECT 1 FROM referenced r WHERE r.hash = a.hash)
                      AND NOT EXISTS (
                          SELECT 1 FROM ${userSettings} s
                          WHERE s.user_id = a.owner_id AND NOT s.world_asset_auto_cleanup
                      )
                    LIMIT ${limit}
                    FOR UPDATE SKIP LOCKED
                )
                DELETE FROM ${worldAssets} a USING doomed
                WHERE a.owner_id = doomed.owner_id AND a.hash = doomed.hash
                  AND a.created_at < ${cutoff.toISOString()}::timestamptz
                RETURNING a.owner_id, a.hash, a.byte_size`);
                return rows.map((row) => ({ ownerId: row.owner_id, hash: row.hash, byteSize: row.byte_size }));
            },
            { isolationLevel: 'read committed' },
        );
    },

    /** 消せたら true。ほかの人が同じ素材を上げていれば、その人の分は残る（URL は使い続けられる）。 */
    async remove(ownerId: string, hash: string): Promise<boolean> {
        const rows = await db
            .delete(worldAssets)
            .where(and(eq(worldAssets.ownerId, ownerId), eq(worldAssets.hash, hash)))
            .returning({ hash: worldAssets.hash });
        return rows.length > 0;
    },

    /** 持ち主の素材をまとめて消し、消せたハッシュを返す（無いもの・ほかの人のものは飛ばす）。 */
    async removeMany(ownerId: string, hashes: readonly string[]): Promise<string[]> {
        if (hashes.length === 0) return [];
        const rows = await db
            .delete(worldAssets)
            .where(and(eq(worldAssets.ownerId, ownerId), inArray(worldAssets.hash, [...hashes])))
            .returning({ hash: worldAssets.hash });
        return rows.map((row) => row.hash);
    },
};
