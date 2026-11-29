import {
    isWorkerMod,
    SocketContext,
    type SocketContextValue,
    useWorld,
    WorkerModHost,
    WorldContext,
    type WorldContextType,
} from '@ubichill/react';
import {
    absoluteEntityTransform,
    type ComponentInstance,
    componentTransformOf,
    hiddenGameObjects,
    type InitialEntity,
    initiallyHiddenEntities,
    type ModLock,
    resolveEntityAssetRefs,
    type WorldDefinition,
    type WorldEnvironmentData,
} from '@ubichill/shared';
import type React from 'react';
import { type Ref, useEffect, useMemo, useRef, useState } from 'react';
import { HOST_MOD_SOURCE, MOD_CDN_URL } from '@/lib/mods/modCdn';
import { useSession } from '@/lib/session';
import { useBlocks } from '@/lib/social/blocks';
import { blockedAuthorsOf } from '@/lib/social/blocksState';
import { editorAssetUrl, editorAssetValue } from '@/lib/worlds/editorAssets';
import { apiFeedReader } from '@/lib/worlds/feedsApi';
import { fetchWorld } from '@/lib/worlds/instancesApi';
import { createPortalLookup } from '@/lib/worlds/portalDestination';
import { css } from '@/styled-system/css';
import { buildWorldLock, EntityRenderer, ModRegistryProvider, useModRegistry } from '@/world';
import { EditorPreviewProvider } from '@/world/editorPreview';
import { FeedViewModeProvider } from '@/world/feedBinding';
import { FeedReaderProvider } from '@/world/feedContext';
import { ModHostServicesBridge } from '@/world/ModHostServicesBridge';
import { PortalLookupProvider } from '@/world/portalNavigation';
import { useScrollVariables, WorldBackdrop, WorldBackground } from '@/world/WorldBackdrop';
import { splitByLayer } from '@/world/worldLayers';

const FALLBACK_ENTITY: ComponentInstance = {
    id: '',
    type: '',
    ownerId: null,
    lockedBy: null,
    data: {},
    transform: { x: 0, y: 0, z: 0, w: 0, h: 0, scale: 1, rotation: 0 },
};

/** 編集モード用エンティティ ID: `edit-${rootIndex}[-childIdx...]*-c${componentIndex}` */
export function makeEditorEntityId(rootEntityIndex: number, componentIndex: number, childPath: number[] = []): string {
    const path = [rootEntityIndex, ...childPath];
    return `edit-${path.join('-')}-c${componentIndex}`;
}

export function parseEditorEntityIndex(id: string): number | null {
    if (!id.startsWith('edit-')) return null;
    const n = Number.parseInt(id.slice('edit-'.length).split('-')[0] ?? '', 10);
    return Number.isFinite(n) ? n : null;
}

interface EditorPreviewProps {
    definition: WorldDefinition;
    /** 実プレビュー本体の追加要素（編集オーバーレイなど）。world 座標系の中に絶対配置される。 */
    overlay?: React.ReactNode;
    /** true なら親コンテナの 100% を埋める。false なら 70vh の固定高さ。 */
    fillContainer?: boolean;
    /** 編集ローカルに非表示にするエンティティの index 集合（modの実体描画も止める） */
    hiddenIndices?: Set<number>;
    /** > 0 のとき world 領域に grid 線 (px) を描画する。 */
    gridStep?: number;
    /** プレビュー領域の背景（mod UI なし）クリック時のハンドラ */
    onBackgroundMouseDown?: () => void;
    /**
     * 部屋で見える通りに描く（サムネイルを撮るとき）。ワールドの境界・スポーンの印・最初は見えない Entity と、
     * 画面に固定した Entity（mod の道具の欄など。ワールドの絵ではない）を出さない。
     */
    roomLook?: boolean;
    /** 描いたワールド全体（背景色を含む）の要素 */
    rootRef?: Ref<HTMLDivElement>;
}

/**
 * インスタンスページと同じ仕組み（SocketContext + WorldContext + ModRegistry）でワールドを描画するが、
 * Socket 接続なしで definition から直接 entities を構築する。
 *
 * - modは実際に Worker で動作する（pen tray, video controls などの本物の UI が見える）
 * - 各 entity wrapper は pointer-events: none を維持する（既存の EntityRenderer 仕様）
 * - 編集オーバーレイは `overlay` で渡し、その上に重ねる（pointer-events: auto を持つ）
 */
export function EditorPreview({
    definition: written,
    overlay,
    fillContainer = false,
    hiddenIndices,
    gridStep,
    onBackgroundMouseDown,
    roomLook = false,
    rootRef,
}: EditorPreviewProps) {
    // ワールドに含めた素材（エディタで上げたドライブの素材）は、このサーバーのドライブから描く
    const initialEntities = useMemo(
        () => resolveEntityAssetRefs(written.spec.initialEntities, editorAssetUrl),
        [written.spec.initialEntities],
    );
    const definition = useMemo(
        () => ({ ...written, spec: { ...written.spec, initialEntities } }),
        [written, initialEntities],
    );
    const env = definition.spec.environment;
    const environment: WorldEnvironmentData = useMemo(
        () => ({
            backgroundColor: env?.backgroundColor ?? '#F0F8FF',
            worldSize: env?.worldSize ?? { width: 2000, height: 1500 },
            backgroundImage: env?.backgroundImage && editorAssetValue(env.backgroundImage),
            backgroundImageFit: env?.backgroundImageFit,
            backgroundVideo: env?.backgroundVideo && editorAssetValue(env.backgroundVideo),
            backgroundVideoFade: env?.backgroundVideoFade,
            backgroundParallax: env?.backgroundParallax,
        }),
        [
            env?.backgroundColor,
            env?.worldSize,
            env?.backgroundImage,
            env?.backgroundImageFit,
            env?.backgroundVideo,
            env?.backgroundVideoFade,
            env?.backgroundParallax,
        ],
    );

    const entities = useMemo(() => {
        const map = new Map<string, ComponentInstance>();
        const walk = (
            entity: InitialEntity,
            origin: { x: number; y: number; z: number },
            pathPrefix: number[],
            parentEntityId: string | undefined,
        ) => {
            const transform = absoluteEntityTransform(entity.transform, origin);
            entity.components.forEach((c, ci) => {
                const id = `edit-${pathPrefix.join('-')}-c${ci}`;
                map.set(id, {
                    id,
                    type: c.type,
                    entityId: entity.id,
                    parentEntityId,
                    ownerId: null,
                    lockedBy: null,
                    // 実行時 (flattenGameObject) と同じく画面固定フラグを引き継ぐ。
                    // 落とすと EditorOverlayStage が一致せず、編集画面だけスクロールしてしまう。
                    overlay: c.overlay,
                    ...(c.parallax !== undefined ? { parallax: c.parallax } : {}),
                    data: (c.data as Record<string, unknown> | undefined) ?? {},
                    transform: componentTransformOf(transform, c.transform),
                });
            });
            entity.children?.forEach((child, childIdx) => {
                walk(child, transform, [...pathPrefix, childIdx], entity.id);
            });
        };
        definition.spec.initialEntities.forEach((e, ei) => {
            if (hiddenIndices?.has(ei)) return;
            walk(e, { x: 0, y: 0, z: 0 }, [ei], undefined);
        });
        return map;
    }, [definition.spec.initialEntities, hiddenIndices]);
    const layers = useMemo(() => splitByLayer(entities), [entities]);
    const stageRef = useRef<HTMLDivElement>(null);
    const scrollRef = useRef<HTMLDivElement>(null);

    const activeMods = useMemo(() => {
        const set = new Set<string>();
        const walk = (e: InitialEntity) => {
            for (const c of e.components) {
                const colon = c.type.indexOf(':');
                set.add(colon === -1 ? c.type : c.type.slice(0, colon));
            }
            e.children?.forEach(walk);
        };
        definition.spec.initialEntities.forEach(walk);
        return Array.from(set);
    }, [definition.spec.initialEntities]);

    // `source.url` のある依存（外部mod）は lock.mods[].baseUrl 経由でしか baseUrl を解決できない
    // （acquireMod の既定 baseUrl は自ホストの /mods 固定）。編集中は保存済み lock を持たないため、
    // dependencies から都度プレビュー用の lock を組み立てて解決できるようにする。
    // entities のドラッグ操作等で definition 自体は頻繁に変わるため、ref で最新値だけ参照し、
    // 実際の再構築は dependencies が変わった時だけに絞る（fetch storm を防ぐ）。
    const dependencies = definition.spec.dependencies;
    const definitionRef = useRef(definition);
    definitionRef.current = definition;
    const [previewLock, setPreviewLock] = useState<ModLock | undefined>(undefined);
    // biome-ignore lint/correctness/useExhaustiveDependencies: dependencies は再構築のトリガーとして意図的に指定（definitionは常にrefで最新参照するため不要）
    useEffect(() => {
        let cancelled = false;
        buildWorldLock(definitionRef.current, MOD_CDN_URL)
            .then(({ lock }) => {
                if (!cancelled) setPreviewLock(lock);
            })
            .catch(() => {
                /* プレビューなので取得失敗は無視（ModRegistry側で not-found として警告される） */
            });
        return () => {
            cancelled = true;
        };
    }, [dependencies]);
    // ModRegistryProvider は一度読み込んだ mod を lock が変わっても読み直さないので、lock の内容が変われば作り直す
    const lockKey = useMemo(() => (previewLock ? JSON.stringify(previewLock) : ''), [previewLock]);

    // ワールドの表示と同じく、ブロックした人の一覧を読むまで mod を読み込まない（読めなければ止めずに読み込む）
    const { data: session } = useSession();
    const blockState = useBlocks(session?.user.id);
    const blocksPending = !!session && blockState.blocks === null && blockState.error === null;

    // ポータルに行き先のワールドを出す（作者が置いたポータルの見た目を確かめられるように。押しても移らない）
    const [portalLookup] = useState(() => createPortalLookup(fetchWorld));

    const hiddenEntities = useMemo(
        () => hiddenGameObjects(entities.values(), new Set(initiallyHiddenEntities(definition.spec.initialEntities))),
        [entities, definition.spec.initialEntities],
    );

    const worldValue: WorldContextType = useMemo(
        () => ({
            entities,
            ephemeralData: new Map(),
            environment,
            availableComponents: [],
            activeMods,
            // エディタは entity 操作を hook 経由で許可しない（編集はオーバーレイで definition を直接書き換える）
            createEntity: async () => null,
            patchEntity: () => {
                /* no-op */
            },
            deleteEntity: () => {
                /* no-op */
            },
            // 最初は見えない Entity（visible: false とその子）。エディタでは薄く描く（EntityRenderer）
            hiddenEntities,
            pressSwitch: () => {
                /* no-op */
            },
            resetWorld: () => {
                /* no-op */
            },
            isConnected: true,
        }),
        [entities, environment, activeMods, hiddenEntities],
    );

    const socketValue: SocketContextValue = useMemo(
        () => ({
            socket: null,
            isConnected: true,
            isConnecting: false,
            users: new Map(),
            currentUser: null,
            error: null,
            sessionReplaced: false,
            joinWorld: () => {
                /* no-op */
            },
            leaveWorld: async () => {
                /* no-op */
            },
            updatePosition: () => {
                /* no-op */
            },
            updateStatus: () => {
                /* no-op */
            },
        }),
        [],
    );

    return (
        <div
            ref={rootRef}
            style={{
                position: 'relative',
                height: fillContainer ? '100%' : '70vh',
                backgroundColor: environment.backgroundColor,
                borderRadius: fillContainer ? 0 : 12,
                // modが大きな z-index (例: avatar:cursor=10100) を持つので、
                // プレビュー外（ヒエラルキー / インスペクタ / アセット等）に漏れて
                // それらを覆わないよう、独立したスタッキングコンテキストに閉じ込める。
                isolation: 'isolate',
            }}
        >
            <SocketContext.Provider value={socketValue}>
                <WorldContext.Provider value={worldValue}>
                    <EditorPreviewProvider value={!roomLook}>
                        {/* フィードを指した部品: 編集中は件が無くても見本を出し、撮るときは今の値を描かない */}
                        <FeedViewModeProvider value={roomLook ? 'capture' : 'edit'}>
                            <PortalLookupProvider value={portalLookup}>
                                <FeedReaderProvider value={apiFeedReader}>
                                    {/* lock に固定されていない mod は実行しないので、試し用の lock ができてから mod を読み込む */}
                                    {previewLock && !blocksPending && (
                                        <ModRegistryProvider
                                            key={lockKey}
                                            lock={previewLock}
                                            source={HOST_MOD_SOURCE}
                                            blockedAuthors={blockedAuthorsOf(blockState)}
                                        >
                                            <PreviewScrollVariables
                                                scrollRef={scrollRef}
                                                stageRef={stageRef}
                                                active={!!previewLock}
                                            />
                                            <ModHostServicesBridge>
                                                <div ref={stageRef} className={css({ display: 'contents' })}>
                                                    <WorldBackdrop
                                                        environment={environment}
                                                        entityIds={layers.backdropEntityIds}
                                                        position="absolute"
                                                        still={!roomLook}
                                                    />
                                                    {/* ワールド座標系のスクロール領域。overlay: true の Entity はここに置かない
                                （実行時の InstanceRenderer と同様、スクロールの影響を受けない別レイヤーにする）。 */}
                                                    <div
                                                        ref={scrollRef}
                                                        onMouseDown={(e) => {
                                                            if (e.target === e.currentTarget) onBackgroundMouseDown?.();
                                                        }}
                                                        data-ubi-mod-surface
                                                        className={css({
                                                            position: 'absolute',
                                                            inset: 0,
                                                            overflow: 'auto',
                                                        })}
                                                    >
                                                        <PreviewStage
                                                            entities={entities}
                                                            worldEntityIds={layers.worldEntityIds}
                                                            environment={environment}
                                                            overlay={overlay}
                                                            gridStep={gridStep}
                                                            showBounds={!roomLook}
                                                            still={!roomLook}
                                                            onBackgroundMouseDown={onBackgroundMouseDown}
                                                        />
                                                    </div>
                                                    {/* overlay: true の Entity 専用レイヤー。上のスクロール領域の外側に置くことで
                                実行画面 (InstanceRenderer の ENTITY_OVERLAY レイヤー) と配置が一致する。 */}
                                                    <EditorOverlayStage
                                                        entityIds={layers.overlayEntityIds}
                                                        hidden={roomLook}
                                                    />
                                                </div>
                                            </ModHostServicesBridge>
                                        </ModRegistryProvider>
                                    )}
                                </FeedReaderProvider>
                            </PortalLookupProvider>
                        </FeedViewModeProvider>
                    </EditorPreviewProvider>
                </WorldContext.Provider>
            </SocketContext.Provider>
        </div>
    );
}

/**
 * overlay: true の Entity だけを、ワールドスクロール領域の外側（画面固定）に描画する。
 * 実行時の InstanceRenderer.tsx における ENTITY_OVERLAY レイヤーのプレビュー相当。
 */
function EditorOverlayStage({ entityIds, hidden }: { entityIds: readonly string[]; hidden: boolean }) {
    if (entityIds.length === 0) return null;
    return (
        <div
            data-ubi-mod-surface
            style={{
                position: 'absolute',
                inset: 0,
                zIndex: 99000,
                pointerEvents: 'none',
                // 外すと mod の Worker が作り直されるので、見えなくするだけにする
                visibility: hidden ? 'hidden' : undefined,
            }}
        >
            {entityIds.map((id) => (
                <EntityRenderer key={id} entityId={id} />
            ))}
        </div>
    );
}

/**
 * world 座標系の絶対配置レイヤー。
 * 既存の EntityRenderer / WorkerModHost をそのまま使ってmodを動作させる。
 */
function PreviewStage({
    entities,
    worldEntityIds,
    environment,
    overlay,
    gridStep,
    showBounds,
    still,
    onBackgroundMouseDown,
}: {
    entities: Map<string, ComponentInstance>;
    worldEntityIds: readonly string[];
    environment: WorldEnvironmentData;
    overlay?: React.ReactNode;
    gridStep?: number;
    showBounds: boolean;
    /** 編集中は視差を消す（奥の層と同じ値） */
    still: boolean;
    onBackgroundMouseDown?: () => void;
}) {
    const { modMap } = useModRegistry();
    const { activeMods } = useWorld();

    // overlay の Entity は EditorOverlayStage（スクロール領域外）・奥の層が描画するのでここでは除外する。
    const renderEntities = useMemo(
        () => worldEntityIds.map((id) => <EntityRenderer key={id} entityId={id} />),
        [worldEntityIds],
    );

    const singletonWorkerMods = useMemo(
        () =>
            Array.from(modMap.values()).filter((p) => {
                if (!isWorkerMod(p) || !p.singleton) return false;
                const modId = p.id.split(':')[0];
                return modId ? activeMods.includes(modId) : false;
            }),
        [modMap, activeMods],
    );

    const { width, height } = environment.worldSize;

    return (
        <div
            data-editor-world
            onMouseDown={(e) => {
                if (e.target === e.currentTarget) onBackgroundMouseDown?.();
            }}
            style={{
                position: 'relative',
                width,
                height,
                minWidth: '100%',
                minHeight: '100%',
            }}
        >
            <WorldBackground environment={environment} still={still} />
            {/* ワールド範囲の境界 + (snap ON 時のみ) グリッド線 */}
            {showBounds && (
                <div
                    aria-hidden
                    style={{
                        position: 'absolute',
                        left: 0,
                        top: 0,
                        width,
                        height,
                        border: '2px dashed rgba(27, 42, 68, 0.35)',
                        pointerEvents: 'none',
                        zIndex: 98999,
                        backgroundImage:
                            gridStep && gridStep > 0
                                ? `linear-gradient(to right, rgba(27,42,68,0.12) 1px, transparent 1px), linear-gradient(to bottom, rgba(27,42,68,0.12) 1px, transparent 1px)`
                                : undefined,
                        backgroundSize: gridStep && gridStep > 0 ? `${gridStep}px ${gridStep}px` : undefined,
                    }}
                />
            )}
            {renderEntities}
            {singletonWorkerMods.map((mod) => {
                if (!isWorkerMod(mod)) return null;
                const entity = Array.from(entities.values()).find((e) => e.type === mod.id) ?? FALLBACK_ENTITY;
                const { x, y, z, w, h } = entity.transform;
                return (
                    <div
                        key={mod.id}
                        style={{
                            position: 'absolute',
                            left: x,
                            top: y,
                            zIndex: z || undefined,
                            width: w > 0 ? w : undefined,
                            height: h > 0 ? h : undefined,
                            pointerEvents: 'none',
                        }}
                    >
                        <WorkerModHost entityId={`singleton:${mod.id}`} entity={entity} definition={mod} />
                    </div>
                );
            })}
            {overlay}
        </div>
    );
}

/** スクロールの量を CSS 変数に書く（視差を確かめる「部屋の見た目」で使う）。フックを条件付きで呼ばないための部品。 */
function PreviewScrollVariables({
    scrollRef,
    stageRef,
    active,
}: {
    scrollRef: React.RefObject<HTMLDivElement | null>;
    stageRef: React.RefObject<HTMLDivElement | null>;
    active: boolean;
}) {
    useScrollVariables(scrollRef, stageRef, active);
    return null;
}
