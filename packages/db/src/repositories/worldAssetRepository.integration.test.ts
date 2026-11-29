import { createHash } from 'node:crypto';
import {
    integrityOfDriveHash,
    type WorldAssetContentType,
    type WorldSignature,
    worldAssetPath,
} from '@ubichill/shared';
import { and, eq, inArray, like, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db } from '../index';
import { users, worldAssets, worldDrafts, worlds } from '../schema';
import { userRepository } from './userRepository';
import { userSettingsRepository } from './userSettingsRepository';
import { worldAssetRepository } from './worldAssetRepository';
import { worldRepository } from './worldRepository';

/** ワールドの素材の DB 統合テスト。DATABASE_URL がある時だけ走る。 */
const RUN = !!process.env.DATABASE_URL;
const stamp = Date.now().toString(36);
const alice = `wa-${stamp}-alice`;
const bob = `wa-${stamp}-bob`;

const image = (hash: string, size = 10, contentType: WorldAssetContentType = 'image/webp') => ({
    hash,
    bytes: new Uint8Array(size).fill(7),
    contentType,
    animated: false,
    width: 4,
    height: 3,
});

describe.skipIf(!RUN)('worldAssetRepository (DB統合)', () => {
    beforeAll(async () => {
        for (const [id, handle] of [
            [alice, `wa_${stamp}_a`],
            [bob, `wa_${stamp}_b`],
        ]) {
            await userRepository.create({ id, name: id, email: `${id}@example.com`, handle, emailVerified: true });
        }
    });
    afterAll(async () => {
        // 持ち主を消すと画像も消える（cascade）
        await db.delete(users).where(like(users.id, `wa-${stamp}%`));
    });

    it('足す・同じ画像は数えない・中身はハッシュで引ける', async () => {
        const quota = 1000;
        expect(await worldAssetRepository.add(alice, image(`${stamp}-1`), quota)).toEqual({ status: 'added' });
        expect(await worldAssetRepository.add(alice, image(`${stamp}-1`), quota)).toEqual({ status: 'exists' });
        expect(await worldAssetRepository.add(bob, image(`${stamp}-1`), quota)).toEqual({ status: 'added' });
        expect(await worldAssetRepository.head(`${stamp}-1`)).toEqual({
            hash: `${stamp}-1`,
            contentType: 'image/webp',
            byteSize: 10,
        });
        expect(await worldAssetRepository.read(`${stamp}-1`, 0, 10)).toEqual(new Uint8Array(10).fill(7));
        expect(await worldAssetRepository.find(alice, `${stamp}-1`)).toMatchObject({
            contentType: 'image/webp',
            animated: false,
            width: 4,
            height: 3,
            byteSize: 10,
        });
        expect(await worldAssetRepository.usageOf(alice)).toEqual({ bytes: 10, count: 1 });
    });

    it('動画の形式・動く画像を持ち、中身は圧縮しない保存で、要る範囲だけを読める（終わりを越える分は返さない）', async () => {
        const [storage] = await db.execute<{ attstorage: string }>(
            sql`select attstorage from pg_attribute where attrelid = 'world_assets'::regclass and attname = 'bytes'`,
        );
        expect(storage?.attstorage).toBe('e');

        const bytes = Uint8Array.from({ length: 300_000 }, (_, n) => n % 251);
        const video = { ...image(`${stamp}-video`, 0, 'video/mp4'), bytes, width: 1920, height: 1080 };
        expect(await worldAssetRepository.add(alice, video, 10_000_000)).toEqual({ status: 'added' });
        await worldAssetRepository.add(alice, { ...image(`${stamp}-anim`), animated: true }, 10_000_000);
        expect(await worldAssetRepository.head(`${stamp}-video`)).toEqual({
            hash: `${stamp}-video`,
            contentType: 'video/mp4',
            byteSize: 300_000,
        });
        expect(await worldAssetRepository.find(alice, `${stamp}-anim`)).toMatchObject({ animated: true });

        expect(await worldAssetRepository.read(`${stamp}-video`, 0, 1)).toEqual(bytes.subarray(0, 1));
        expect(await worldAssetRepository.read(`${stamp}-video`, 123_456, 70_000)).toEqual(
            bytes.subarray(123_456, 193_456),
        );
        expect(await worldAssetRepository.read(`${stamp}-video`, 299_999, 10)).toEqual(bytes.subarray(299_999));
        expect(await worldAssetRepository.read(`${stamp}-video`, 300_000, 10)).toEqual(new Uint8Array());
        expect(await worldAssetRepository.read(`${stamp}-missing`, 0, 10)).toBeUndefined();
        expect(await worldAssetRepository.head(`${stamp}-missing`)).toBeUndefined();

        await worldAssetRepository.remove(alice, `${stamp}-video`);
        await worldAssetRepository.remove(alice, `${stamp}-anim`);
    });

    it('同時に上げても合計の上限を越えない。越えるときは今の合計を返す', async () => {
        // bob は前の試験で 10 バイト持っているので、10 バイトの画像を足せるのは 2 枚
        const outcomes = await Promise.all(
            Array.from({ length: 6 }, (_, n) => worldAssetRepository.add(bob, image(`${stamp}-c${n}`), 30)),
        );
        expect(outcomes.filter((o) => o.status === 'added')).toHaveLength(2);
        expect(outcomes.filter((o) => o.status === 'over-quota')).toHaveLength(4);
        expect(await worldAssetRepository.add(bob, image(`${stamp}-big`, 20_000), 10_000)).toEqual({
            status: 'over-quota',
            usedBytes: 30,
        });
        // ちょうど上限までは置ける
        expect(await worldAssetRepository.add(bob, image(`${stamp}-edge`, 5), 35)).toEqual({ status: 'added' });
    });

    it('数は数えない（小さい画像なら 200 枚を越えて置ける）', async () => {
        const many = Array.from({ length: 201 }, (_, n) => image(`${stamp}-many-${n}`, 1));
        for (const one of many) {
            expect((await worldAssetRepository.add(alice, one, 1000)).status).toBe('added');
        }
        expect((await worldAssetRepository.usageOf(alice)).count).toBe(202);
        await db.delete(worldAssets).where(like(worldAssets.hash, `${stamp}-many-%`));
    });

    it('サーバー全体の合計', async () => {
        const before = await worldAssetRepository.totalBytes();
        await worldAssetRepository.add(alice, image(`${stamp}-total`, 123), 100_000);
        expect((await worldAssetRepository.totalBytes()) - before).toBe(123);
        await worldAssetRepository.remove(alice, `${stamp}-total`);
    });

    it('消せるのは自分の分だけで、ほかの人が上げた同じ画像は残る', async () => {
        expect(await worldAssetRepository.remove(alice, `${stamp}-1`)).toBe(true);
        expect(await worldAssetRepository.remove(alice, `${stamp}-1`)).toBe(false);
        expect(await worldAssetRepository.head(`${stamp}-1`)).toBeDefined();
    });

    describe('removeUnreferenced', () => {
        // ほかの試験の画像（今の時刻）に触れないよう、ずっと前の時刻で試す
        const cutoff = new Date('2001-01-02T00:00:00Z');
        const old = new Date('2001-01-01T00:00:00Z');
        const quota = 100_000;
        const hashOf = (label: string) => createHash('sha256').update(`${stamp}:${label}`).digest('base64url');
        const url = (label: string, type: WorldAssetContentType = 'image/webp') =>
            `https://ubi.example${worldAssetPath(hashOf(label), type)}`;
        const draft = (definition: unknown) => ({ definition, lock: null, unpublish: false });
        const publishInput = (definition: unknown, version = '1.0.0') => ({
            version,
            definition,
            lock: null,
            signature: {} as WorldSignature,
            contentHash: `${stamp}-${version}-${JSON.stringify(definition).length}`,
        });
        const upload = async (
            ownerId: string,
            label: string,
            createdAt: Date,
            type: WorldAssetContentType = 'image/webp',
        ) => {
            expect(await worldAssetRepository.add(ownerId, image(hashOf(label), 10, type), quota)).toEqual({
                status: 'added',
            });
            await db
                .update(worldAssets)
                .set({ createdAt })
                .where(and(eq(worldAssets.ownerId, ownerId), eq(worldAssets.hash, hashOf(label))));
        };
        /** `持ち主:ラベル`。ほかの回の残り（ラベルの無い行）は除く */
        const named = (labels: string[], rows: Array<{ ownerId: string; hash: string }>) =>
            rows
                .flatMap((row) => {
                    const label = labels.find((l) => hashOf(l) === row.hash);
                    return label ? [`${row.ownerId === alice ? 'alice' : 'bob'}:${label}`] : [];
                })
                .sort();
        const remaining = async (labels: string[]) =>
            named(
                labels,
                await db
                    .select({ ownerId: worldAssets.ownerId, hash: worldAssets.hash })
                    .from(worldAssets)
                    .where(inArray(worldAssets.hash, labels.map(hashOf))),
            );
        const sweepAll = async (labels: string[]) =>
            named(labels, await worldAssetRepository.removeUnreferenced(cutoff, 1000));

        it('どのワールドにも使われず猶予を過ぎた画像だけを消す。使っているのがほかの人のワールドでも、版だけでも残す', async () => {
            const labels = [
                'in-draft',
                'in-version',
                'in-bobs-world',
                'encoded',
                'at-cutoff',
                'fresh',
                'orphan',
                'text-only',
            ];
            for (const label of labels) {
                await upload(
                    alice,
                    label,
                    label === 'at-cutoff' ? cutoff : label === 'fresh' ? new Date(cutoff.getTime() + 1) : old,
                );
            }
            await upload(bob, 'orphan', old);
            await worldRepository.saveDraft(
                { authorId: alice, worldName: `sweep-draft-${stamp}` },
                draft({ entities: [{ components: [{ type: 'core:image', data: { src: url('in-draft') } }] }] }),
            );
            await worldRepository.publish(
                { authorId: alice, worldName: `sweep-version-${stamp}` },
                publishInput({ spec: { thumbnail: url('in-version') } }),
            );
            // 複製したワールド: bob のワールドが alice の上げた画像を指す
            await worldRepository.saveDraft(
                { authorId: bob, worldName: `sweep-copy-${stamp}` },
                draft({
                    spec: {
                        environment: { backgroundImage: url('in-bobs-world') },
                        links: [`https://proxy.example/?u=${encodeURIComponent(url('encoded'))}`],
                    },
                    // .webp の付かないハッシュは画像を指していない
                    notes: `${hashOf('text-only')} を後で使う`,
                }),
            );

            const removed = await sweepAll(labels);
            expect(removed).toEqual(['alice:orphan', 'alice:text-only', 'bob:orphan']);
            expect(await remaining(labels)).toEqual(
                ['in-draft', 'in-version', 'in-bobs-world', 'encoded', 'at-cutoff', 'fresh']
                    .map((l) => `alice:${l}`)
                    .sort(),
            );
            expect(await worldAssetRepository.head(hashOf('orphan'))).toBeUndefined();
        });

        it('使われている動画（MP4・WebM）と動く画像は消さない。使われていない動画は画像と同じく消す', async () => {
            const labels = ['mp4-in-draft', 'webm-in-version', 'mp4-in-text', 'video-orphan', 'mp4-as-webp'];
            await upload(alice, 'mp4-in-draft', old, 'video/mp4');
            await upload(alice, 'webm-in-version', old, 'video/webm');
            await upload(alice, 'mp4-in-text', old, 'video/mp4');
            await upload(alice, 'video-orphan', old, 'video/webm');
            // 定義では別の拡張子で指していても、ハッシュが同じなら使われている
            await upload(alice, 'mp4-as-webp', old, 'video/mp4');
            await worldRepository.saveDraft(
                { authorId: alice, worldName: `sweep-video-draft-${stamp}` },
                draft({
                    spec: { environment: { backgroundVideo: url('mp4-in-draft', 'video/mp4') } },
                    notes: `動画: ${url('mp4-in-text', 'video/mp4')}・${url('mp4-as-webp', 'image/webp')}`,
                }),
            );
            await worldRepository.publish(
                { authorId: alice, worldName: `sweep-video-version-${stamp}` },
                publishInput({ entities: [{ data: { src: url('webm-in-version', 'video/webm') } }] }),
            );

            expect(await sweepAll(labels)).toEqual(['alice:video-orphan']);
            expect(await remaining(labels)).toEqual(
                ['mp4-in-draft', 'webm-in-version', 'mp4-in-text', 'mp4-as-webp'].map((l) => `alice:${l}`).sort(),
            );
        });

        it('ワールドに含めた素材（asset:<hash>.<拡張子> の参照・spec.assets のパス）も使っているとみなす', async () => {
            const labels = ['asset-thumb', 'asset-video', 'assets-key-only', 'asset-orphan'];
            await upload(alice, 'asset-thumb', old);
            await upload(alice, 'asset-video', old, 'video/mp4');
            await upload(alice, 'assets-key-only', old);
            await upload(alice, 'asset-orphan', old);
            const file = (label: string, extension = 'webp') => `${hashOf(label)}.${extension}`;
            const integrity = (label: string) => integrityOfDriveHash(hashOf(label));
            await worldRepository.publish(
                { authorId: alice, worldName: `sweep-asset-ref-${stamp}` },
                publishInput({
                    apiVersion: 'ubichill.com/v1alpha2',
                    spec: {
                        thumbnail: `asset:${file('asset-thumb')}`,
                        environment: { backgroundVideo: `asset:${file('asset-video', 'mp4')}` },
                        assets: {
                            [file('asset-thumb')]: integrity('asset-thumb'),
                            [file('asset-video', 'mp4')]: integrity('asset-video'),
                        },
                    },
                }),
            );
            // 参照から外れて spec.assets にだけ残っている
            await worldRepository.saveDraft(
                { authorId: alice, worldName: `sweep-asset-key-${stamp}` },
                draft({ spec: { assets: { [file('assets-key-only')]: integrity('assets-key-only') } } }),
            );

            expect(await sweepAll(labels)).toEqual(['alice:asset-orphan']);
            expect(await remaining(labels)).toEqual(
                ['asset-thumb', 'asset-video', 'assets-key-only'].map((l) => `alice:${l}`).sort(),
            );
        });

        it('上げ直した画像は猶予を数え直す。ワールドを消すと、次の掃除で消える', async () => {
            const labels = ['reuploaded', 'deleted-world'];
            await upload(alice, 'reuploaded', old);
            await upload(alice, 'deleted-world', old);
            expect(await worldAssetRepository.add(alice, image(hashOf('reuploaded')), quota)).toEqual({
                status: 'exists',
            });
            const saved = await worldRepository.saveDraft(
                { authorId: alice, worldName: `sweep-gone-${stamp}` },
                draft({ spec: { thumbnail: url('deleted-world') } }),
            );
            expect(await sweepAll(labels)).toEqual([]);

            if (saved.status !== 'draft') throw new Error('下書きを保存できませんでした');
            expect(await worldRepository.delete(saved.worldId)).toBe(true);
            expect(await sweepAll(labels)).toEqual(['alice:deleted-world']);
            expect(await remaining(labels)).toEqual(['alice:reuploaded']);
        });

        describe('定義の保存と重なったとき', () => {
            const deferred = () => {
                const d = { resolve: () => {} };
                const promise = new Promise<void>((resolve) => {
                    d.resolve = resolve;
                });
                return { promise, resolve: () => d.resolve() };
            };
            const poll = async (label: string, check: () => Promise<boolean>, left = 250): Promise<void> => {
                if (await check()) return;
                if (left === 0) throw new Error(`${label} にならない`);
                await new Promise((r) => setTimeout(r, 20));
                return poll(label, check, left - 1);
            };
            /** 参照のロック（掃除と保存の順番）の、取れている・待っている mode */
            const referenceLocks = async () =>
                db.execute<{ mode: string; granted: boolean }>(sql`
                    select mode, granted from pg_locks
                    where locktype = 'advisory' and objsubid = 1
                      and ((classid::bigint << 32) | objid::bigint) = hashtextextended('world-asset-references', 0)`);
            const hasReferenceLock = async (mode: 'ShareLock' | 'ExclusiveLock', granted: boolean) =>
                (await referenceLocks()).some((l) => l.mode === mode && l.granted === granted);
            const blockedBy = async (pid: number) => {
                const [row] = await db.execute<{ n: number }>(
                    sql`select count(*)::int as n from pg_stat_activity where ${pid} = any(pg_blocking_pids(pid))`,
                );
                return (row?.n ?? 0) > 0;
            };
            /** 別の接続で `hold` を実行したまま、release まで commit しない */
            const holdOpen = async (
                hold: (tx: Parameters<Parameters<typeof db.transaction>[0]>[0]) => Promise<void>,
            ) => {
                const held = deferred();
                const release = deferred();
                const pid = { value: 0 };
                const done = db.transaction(async (tx) => {
                    const [row] = await tx.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);
                    pid.value = row?.pid ?? 0;
                    await hold(tx);
                    held.resolve();
                    await release.promise;
                });
                await held.promise;
                return {
                    pid: pid.value,
                    release: async () => {
                        release.resolve();
                        await done;
                    },
                };
            };
            const settled = (promise: Promise<unknown>) => {
                const state = { done: false };
                void promise.then(
                    () => (state.done = true),
                    () => (state.done = true),
                );
                return state;
            };

            it.each([
                ['下書き', 'raced-draft'],
                ['版', 'raced-version'],
            ])(
                '掃除が参照を読む前に始まった保存（%s）が、古い使われていない画像を指してコミットしたら消さない',
                async (kind, label) => {
                    await upload(alice, label, old);
                    const created = await worldRepository.saveDraft(
                        { authorId: alice, worldName: `race-${label}-${stamp}` },
                        draft({}),
                    );
                    if (created.status !== 'draft') throw new Error('ワールドを作れませんでした');
                    const target = { authorId: alice, worldName: `race-${label}-${stamp}`, worldId: created.worldId };
                    const definition = { spec: { thumbnail: url(label) } };

                    // ワールドの行を押さえて、保存をトランザクションの途中（参照のロックを取った後）で止める
                    const row = await holdOpen(async (tx) => {
                        await tx
                            .select({ id: worlds.id })
                            .from(worlds)
                            .where(eq(worlds.id, created.worldId))
                            .for('update');
                    });
                    const saving =
                        kind === '下書き'
                            ? worldRepository.saveDraft(target, draft(definition))
                            : worldRepository.publish(target, publishInput(definition, `1.0.0-${label}`));
                    await poll('保存がワールドの行を待つ', () => blockedBy(row.pid));

                    const sweeping = worldAssetRepository.removeUnreferenced(cutoff, 1000);
                    const sweep = settled(sweeping);
                    await poll(
                        '掃除が保存を待つか、終わる',
                        async () => sweep.done || (await hasReferenceLock('ExclusiveLock', false)),
                    );

                    await row.release();
                    expect(await saving).toMatchObject({ worldId: created.worldId });
                    expect(named([label], await sweeping)).toEqual([]);
                    expect(await remaining([label])).toEqual([`alice:${label}`]);
                },
            );

            it('掃除が先に排他を取ったら、その回の判断に従う。保存は掃除のコミットを待ってから通る', async () => {
                const label = 'swept-first';
                await upload(alice, label, old);
                const worldName = `race-${label}-${stamp}`;

                // 版の表を押さえて、掃除を排他を取った後（DELETE の前）で止める（下書きの保存は版の表を使わない）
                const table = await holdOpen(async (tx) => {
                    await tx.execute(sql`lock table world_versions in access exclusive mode`);
                });
                const sweeping = worldAssetRepository.removeUnreferenced(cutoff, 1000);
                await poll(
                    '掃除が排他を取って版の表を待つ',
                    async () => (await hasReferenceLock('ExclusiveLock', true)) && (await blockedBy(table.pid)),
                );

                const saving = worldRepository.saveDraft(
                    { authorId: alice, worldName },
                    draft({ thumbnail: url(label) }),
                );
                const save = settled(saving);
                await poll('保存が掃除を待つ', () => hasReferenceLock('ShareLock', false));
                expect(save.done).toBe(false);

                await table.release();
                expect(named([label], await sweeping)).toEqual([`alice:${label}`]);
                const saved = await saving;
                if (saved.status !== 'draft') throw new Error('下書きを保存できませんでした');
                const [row] = await db
                    .select({ definition: worldDrafts.definition })
                    .from(worldDrafts)
                    .where(eq(worldDrafts.worldId, saved.worldId));
                expect(row?.definition).toEqual({ thumbnail: url(label) });
                expect(await remaining([label])).toEqual([]);
            });
        });

        it('1 回に消すのは limit 枚まで。残りは次の回に消す', async () => {
            const labels = ['batch-1', 'batch-2', 'batch-3'];
            for (const label of labels) await upload(bob, label, old);
            const first = await worldAssetRepository.removeUnreferenced(cutoff, 2);
            expect(first).toHaveLength(2);
            expect(first[0]).toMatchObject({ byteSize: 10 });
            await sweepAll(labels);
            expect(await remaining(labels)).toEqual([]);
            expect(await worldAssetRepository.removeUnreferenced(cutoff, 2)).toEqual([]);
        });

        it('自動で消すのを止めた人の画像は消さない。戻せば次の掃除で消える', async () => {
            const labels = ['kept-by-choice', 'not-chosen'];
            await upload(alice, 'kept-by-choice', old);
            await upload(bob, 'not-chosen', old);
            expect(await userSettingsRepository.getStorage(alice)).toEqual({ autoCleanup: true });
            await userSettingsRepository.setStorage(alice, { autoCleanup: false });
            expect(await userSettingsRepository.getStorage(alice)).toEqual({ autoCleanup: false });

            expect(await sweepAll(labels)).toEqual(['bob:not-chosen']);
            expect(await remaining(labels)).toEqual(['alice:kept-by-choice']);

            await userSettingsRepository.setStorage(alice, { autoCleanup: true });
            expect(await sweepAll(labels)).toEqual(['alice:kept-by-choice']);
        });
    });

    describe('listPageByOwner', () => {
        const hashOf = (label: string) => createHash('sha256').update(`${stamp}:list:${label}`).digest('base64url');
        const url = (label: string, type: WorldAssetContentType = 'image/webp') =>
            `https://ubi.example${worldAssetPath(hashOf(label), type)}`;

        it('自分のワールドの下書き・版から指されていれば、そのワールドを 1 回ずつ名前の順に返す。ほかの人のワールドは数えない', async () => {
            for (const label of ['both', 'version-only', 'bobs-only', 'unused']) {
                await worldAssetRepository.add(alice, image(hashOf(label)), 100_000);
            }
            await worldAssetRepository.add(alice, image(hashOf('video'), 10, 'video/webm'), 100_000);
            const published = await worldRepository.publish(
                { authorId: alice, worldName: `b-list-${stamp}` },
                {
                    version: '1.0.0',
                    definition: { spec: { thumbnail: url('both'), image: url('version-only') } },
                    lock: null,
                    signature: {} as WorldSignature,
                    contentHash: `${stamp}-list`,
                },
            );
            if (published.status !== 'published') throw new Error('公開できませんでした');
            // 公開した後の下書きでも同じ画像を 2 回使う
            await worldRepository.saveDraft(
                { authorId: alice, worldName: `b-list-${stamp}`, worldId: published.worldId },
                { definition: { a: url('both'), b: url('both') }, lock: null, unpublish: false },
            );
            const drafted = await worldRepository.saveDraft(
                { authorId: alice, worldName: `a-list-${stamp}` },
                { definition: { a: url('both'), v: url('video', 'video/webm') }, lock: null, unpublish: false },
            );
            if (drafted.status !== 'draft') throw new Error('下書きを保存できませんでした');
            await worldRepository.saveDraft(
                { authorId: bob, worldName: `list-${stamp}` },
                { definition: { a: url('bobs-only') }, lock: null, unpublish: false },
            );

            const listed = (await worldAssetRepository.listPageByOwner(alice, { limit: 1000 })).rows;
            const usedBy = new Map(listed.map((row) => [row.hash, row.usedBy] as const));
            expect(listed.find((row) => row.hash === hashOf('video'))).toMatchObject({
                contentType: 'video/webm',
                animated: false,
            });
            expect(usedBy.get(hashOf('video'))).toEqual([{ worldId: drafted.worldId, worldName: `a-list-${stamp}` }]);
            expect(usedBy.get(hashOf('both'))).toEqual([
                { worldId: drafted.worldId, worldName: `a-list-${stamp}` },
                { worldId: published.worldId, worldName: `b-list-${stamp}` },
            ]);
            expect(usedBy.get(hashOf('version-only'))).toEqual([
                { worldId: published.worldId, worldName: `b-list-${stamp}` },
            ]);
            expect(usedBy.get(hashOf('bobs-only'))).toEqual([]);
            expect(usedBy.get(hashOf('unused'))).toEqual([]);
        });

        it('ページに分けて、同じ時刻（マイクロ秒まで同じ・ミリ秒だけ同じ）の画像も重ならず抜けずに読める', async () => {
            const carol = `wa-${stamp}-carol`;
            await userRepository.create({
                id: carol,
                name: carol,
                email: `${carol}@example.com`,
                handle: `wa_${stamp}_c`,
                emailVerified: true,
            });
            const labels = Array.from({ length: 7 }, (_, n) => `page-${n}`);
            for (const label of labels) await worldAssetRepository.add(carol, image(hashOf(label)), 100_000);
            // 2 個はマイクロ秒まで同じ、2 個は同じミリ秒の中で違うマイクロ秒
            const times = [
                '2026-11-01T00:00:00.000100Z',
                '2026-11-01T00:00:00.000100Z',
                '2026-11-01T00:00:00.000900Z',
                '2026-11-01T00:00:00.000200Z',
                '2026-11-02T00:00:00Z',
                '2026-11-03T00:00:00Z',
                '2026-11-03T00:00:00Z',
            ];
            for (const [n, label] of labels.entries()) {
                await db.execute(
                    sql`UPDATE world_assets SET created_at = ${times[n]}::timestamptz WHERE owner_id = ${carol} AND hash = ${hashOf(label)}`,
                );
            }
            const readAll = async (
                after: Parameters<typeof worldAssetRepository.listPageByOwner>[1]['after'],
                seen: string[],
            ): Promise<string[]> => {
                const page = await worldAssetRepository.listPageByOwner(carol, { limit: 2, after });
                const next = [...seen, ...page.rows.map((row) => row.hash)];
                return page.next ? readAll(page.next, next) : next;
            };
            const ids = await readAll(undefined, []);
            expect(ids).toHaveLength(7);
            expect(new Set(ids).size).toBe(7);
            // 新しい順
            expect(ids.slice(0, 2).sort()).toEqual([hashOf('page-5'), hashOf('page-6')].sort());
            expect(ids[2]).toBe(hashOf('page-4'));
            expect(ids[3]).toBe(hashOf('page-2'));
            expect(ids[4]).toBe(hashOf('page-3'));
            expect(await worldAssetRepository.usageOf(carol)).toEqual({ bytes: 70, count: 7 });

            // まとめて消す: 自分のものだけ・無いものは飛ばす
            expect(
                (await worldAssetRepository.removeMany(carol, [hashOf('page-0'), hashOf('page-1'), 'missing'])).sort(),
            ).toEqual([hashOf('page-0'), hashOf('page-1')].sort());
            expect(await worldAssetRepository.removeMany(alice, [hashOf('page-2')])).toEqual([]);
            expect(await worldAssetRepository.removeMany(carol, [])).toEqual([]);
            expect((await worldAssetRepository.usageOf(carol)).count).toBe(5);
        });
    });
});
