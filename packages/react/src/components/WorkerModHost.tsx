/**
 * WorkerModHost — Worker ベースmod向け React ホスト。
 *
 * 責務（orchestration のみ）:
 * - useModWorker でサンドボックスのライフサイクルを管理
 * - 各 useMod* hook を合成して handlers を組み立てる
 * - definition.onHostMessage を通じたカスタムメッセージのmod側委譲
 */

import { routeEmit } from '@ubichill/sandbox';
import {
    type ComponentInstance,
    frameMediaTargets,
    type InputFrameEvent,
    isMediaOutputField,
    resolveRefs,
} from '@ubichill/shared';
import type React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { editorSchemaRegistry } from '../editorSchemaRegistry';
import { useModBroadcast } from '../hooks/useModBroadcast';
import { useModCanvas } from '../hooks/useModCanvas';
import { useModEntitySync } from '../hooks/useModEntitySync';
import { useModFetch } from '../hooks/useModFetch';
import { useModFeed, useModPortal } from '../hooks/useModHostServices';
import { useModIdentity } from '../hooks/useModIdentity';
import { useModMedia } from '../hooks/useModMedia';
import { useModPresence } from '../hooks/useModPresence';
import { useModUI } from '../hooks/useModUI';
import { useModWorld } from '../hooks/useModWorld';
import { useSocket } from '../hooks/useSocket';
import { useWorld } from '../hooks/useWorld';
import { isOwnComponentCommand } from '../lib/commandSecurity';
import {
    collectAncestorGameObjectIds,
    collectSubtreeGameObjectIds,
    computeDeclaredEntityRefTargets,
    isVisibleInScope,
    type WatchScope,
} from '../lib/entityScope';
import { ridingSyncRef } from '../ridingSyncRef';
import { openModSurface } from '../surface/surfaceController';
import { modPermissionSubject, type WorkerModDefinition } from '../types';
import { useModWorker } from '../useModWorker';
import { useWorkerLoading } from '../WorkerLoadingContext';
import { useHold } from './HoldContext';
import { MediaSurfacePortal } from './MediaSurfacePortal';
import { ModUIMount } from './ModUIMount';
import { useUbiPermissions } from './PermissionContext';
import { filterRideInput, useRide } from './RideContext';

export interface WorkerModHostProps {
    entityId: string;
    entity: ComponentInstance;
    definition: WorkerModDefinition;
}

export const WorkerModHost: React.FC<WorkerModHostProps> = ({ entityId, entity, definition }) => {
    const { users, currentUser, updatePosition } = useSocket();
    const { entities, patchEntity } = useWorld();
    const { handleGripCommand } = useHold();
    const { handleRideCommand } = useRide();
    const permissions = useUbiPermissions();

    // on-demand 認可: Provider があるときだけ authorizeCapability を渡す（無い場合は
    // 宣言 capability の静的判定にフォールバック）。modId 束縛済みで identity 安定。
    // definition.id は "mod:component" 形式。信頼境界はmod単位なので ":" の前を使う
    // （同一modの全コンポーネントで許可を共有する）。
    // lock が許す権限（definition.capabilities）が天井。ユーザー設定の既定で許される権限でも、lock に無ければ許さない。
    const subject = modPermissionSubject(definition);
    const capabilities = definition.capabilities;
    const authorizeCapability = useMemo(
        () =>
            permissions
                ? (capability: string) =>
                      (capabilities?.includes(capability) ?? false) &&
                      permissions.authorizeCapability(subject, capability)
                : undefined,
        [permissions, subject, capabilities],
    );

    // 読み込み時に要求 capability をまとめて承認してもらい、**決定が済むまで Worker を実行しない**。
    // ダウンロード済みコードは保持されるが、実行（Worker 生成）は enabled=true になってから。
    // 決定後は許可/拒否どちらでも実行する（拒否した権限は実行時ゲートが個別に拒否）。
    // Provider 不在（エディタ Preview 等）は即実行。
    const authorizeMod = permissions?.authorizeMod;
    const declaredCapabilities = definition.capabilities;
    const [enabled, setEnabled] = useState(false);
    useEffect(() => {
        if (!authorizeMod) {
            setEnabled(true);
            return;
        }
        let cancelled = false;
        setEnabled(false);
        authorizeMod(subject, declaredCapabilities ?? []).then(() => {
            if (!cancelled) setEnabled(true); // 決定後は許可/拒否とも実行
        });
        return () => {
            cancelled = true;
        };
    }, [authorizeMod, subject, declaredCapabilities]);
    const hostDivRef = useRef<HTMLDivElement>(null);
    const workerLoading = useWorkerLoading();

    // Context changes immediately notify the parent via prop
    const workerRegistrationRef = useRef<{ markReady: () => void; unregister: () => void } | null>(null);

    useEffect(() => {
        // 実行が始まる（enabled）ときだけロード対象に数える。承認待ち/拒否のmodで
        // ワールドのロード表示がハングしないようにする。
        if (workerLoading && enabled) {
            const reg = workerLoading.registerWorker();
            workerRegistrationRef.current = reg;
            return () => reg.unregister();
        }
    }, [workerLoading, enabled]);

    const updatePositionRef = useRef(updatePosition);
    const patchEntityRef = useRef(patchEntity);
    const currentUserRef = useRef(currentUser);
    useEffect(() => {
        updatePositionRef.current = updatePosition;
        patchEntityRef.current = patchEntity;
        currentUserRef.current = currentUser;
    });

    // ── onNetworkBroadcast は useModWorker より後に確定するため ref で橋渡し ──
    const onNetworkBroadcastRef = useRef<((type: string, data: unknown) => void) | null>(null);

    // ── サブ hooks ─────────────────────────────────────────────────
    const { getCanvasRef, canvasHandlers } = useModCanvas(definition, hostDivRef);
    const { vnodes, onRender, sendAction, sendEventRef } = useModUI();
    const { getVideoRef, mediaHandlers } = useModMedia(definition, sendEventRef, entity.entityId ?? entityId);
    const onFetch = useModFetch(definition);
    const onIdentityToken = useModIdentity(definition);
    const onFeedRead = useModFeed();
    const onPortalTravel = useModPortal(definition);
    const filterInputEvents = useCallback(
        (events: InputFrameEvent[]) => filterRideInput(events, ridingSyncRef.get(), entityId),
        [entityId],
    );

    // entityRef/entityRefArray として宣言されたフィールドの実値 (entity.data) から、
    // watchScope 外でも許可する対象 GameObject id を算出する（詳細は computeDeclaredEntityRefTargets 参照）。
    const { declaredReadTargets, declaredWriteTargets } = useMemo(() => {
        const { read, write } = computeDeclaredEntityRefTargets(
            definition.dataFields,
            (entity.data ?? {}) as Record<string, unknown>,
        );
        return {
            declaredReadTargets: read.size > 0 ? read : undefined,
            declaredWriteTargets: write.size > 0 ? write : undefined,
        };
    }, [definition.dataFields, entity.data]);

    const resolvedRefs = useMemo(
        () => resolveRefs(definition.dataFields, (entity.data ?? {}) as Record<string, unknown>),
        [definition.dataFields, entity.data],
    );
    // core:media を指す entityRef は、そのフィールド名を targetId とするメディアの描画先になる
    const mediaRefs = useMemo(
        () => resolvedRefs.filter((ref) => isMediaOutputField(definition.dataFields?.[ref.field])),
        [resolvedRefs, definition.dataFields],
    );
    // 同じ名前の出力があれば、自分の枠には描かない（1 つの targetId に <video> を 2 つ作らない）
    const frameTargets = useMemo(
        () => frameMediaTargets(definition.mediaTargets, definition.dataFields),
        [definition.mediaTargets, definition.dataFields],
    );
    const refsRef = useRef(resolvedRefs);
    useEffect(() => {
        refsRef.current = resolvedRefs;
    });

    const worldHandlers = useModWorld(
        definition.watchScope ?? 'subtree',
        entity.entityId,
        declaredReadTargets,
        declaredWriteTargets,
    );

    // ── Worker 起動時点の watchEntityTypes マッチ分を抽出 ──────────────
    // watchScope='subtree' (default) は自 GameObject + 子孫 の Component を可視。
    // watchScope='parent' は自 GameObject + 祖先 の Component を可視。
    const scope: WatchScope = definition.watchScope ?? 'subtree';
    const scopedIds = useMemo(() => {
        if (!entity.entityId) return null;
        if (scope === 'subtree') return collectSubtreeGameObjectIds(entities.values(), entity.entityId);
        if (scope === 'parent') return collectAncestorGameObjectIds(entities.values(), entity.entityId);
        return null;
    }, [entities, scope, entity.entityId]);
    const initialEntities = useMemo<ComponentInstance[]>(() => {
        const types = definition.watchEntityTypes;
        if (!types?.length) return [];
        const typeSet = new Set(types);
        const out: ComponentInstance[] = [];
        for (const e of entities.values()) {
            if (!typeSet.has(e.type)) continue;
            if (!isVisibleInScope(e, scope, entity.entityId, scopedIds)) continue;
            out.push(e);
        }
        return out;
    }, [entities, definition.watchEntityTypes, scope, entity.entityId, scopedIds]);

    // ── Worker ────────────────────────────────────────────────────
    const { sendEvent, workerRevision, setScrollElement } = useModWorker({
        modCode: definition.workerCode,
        modId: definition.id,
        permissionSubject: subject,
        componentInstanceId: entityId,
        entityId: entity.entityId,
        parentEntityId: entity.parentEntityId,
        componentType: entity.type,
        refs: () => refsRef.current,
        capabilities: definition.capabilities,
        authorizeCapability,
        enabled,
        myUserId: currentUser?.id,
        modBase: definition.modBase,
        assetIntegrity: definition.assetIntegrity,
        watchEntityTypes: definition.watchEntityTypes,
        initialEntities,
        filterInputEvents,
        handlers: {
            ...canvasHandlers,
            ...mediaHandlers,
            ...worldHandlers,
            onSurfaceOpen: (context) => openModSurface(hostDivRef.current, context),
            onReady: () => workerRegistrationRef.current?.markReady(),
            onRender,
            // worker が報告した Inspector 用スキーマをレジストリへ。World エディタが参照する。
            onEditorSchema: (componentType, schema) => editorSchemaRegistry.set(componentType, schema),
            onFetch,
            onIdentityToken,
            onFeedRead,
            onPortalTravel,
            onNetworkBroadcast: (type, data) => onNetworkBroadcastRef.current?.(type, data),
            onEventEmit: (type, data, route, targetType, senderId) =>
                routeEmit({
                    senderComponentInstanceId: senderId,
                    type,
                    data,
                    route,
                    targetType,
                }),
            onGripCommand: (payload, senderId) => {
                if (payload.action !== 'setHover' && !isOwnComponentCommand(senderId, payload.entityId, entityId)) {
                    return;
                }
                if (payload.action === 'setHover' && senderId !== entityId) return;
                handleGripCommand(payload);
                // 永続化は share='persistent' のときだけ。
                // share='local'/'presence' で持っているものは他クライアントには影響しないので、
                // ここで lockedBy / heldEntityId を server に書くと、別人が persistent で持ってる
                // 同 entity の状態を上書きしてしまう可能性がある (= Copilot 指摘の bug)。
                const canPersist = authorizeCapability
                    ? authorizeCapability('scene:update')
                    : (definition.capabilities?.includes('scene:update') ?? false);
                if (payload.action === 'hold' && payload.share === 'persistent' && canPersist) {
                    const myId = currentUserRef.current?.id ?? null;
                    patchEntityRef.current(payload.entityId, {
                        lockedBy: myId,
                        // heldOffset: リモートクライアントが追従先を計算するのに使う (CursorLayer +
                        // EntityRenderer の初期位置)。grip ごとに違うオフセットを共通ソースから読めるように。
                        data: { isHeld: true, heldOffset: { x: payload.offsetX, y: payload.offsetY } },
                    });
                } else if (payload.action === 'release' && payload.share === 'persistent' && canPersist) {
                    patchEntityRef.current(payload.entityId, {
                        lockedBy: null,
                        data: { isHeld: false, heldOffset: null },
                    });
                }
            },
            onRideCommand: (payload, senderId) => {
                if (!isOwnComponentCommand(senderId, payload.entityId, entityId)) return;
                // lockedBy 自体は Ubi.ride の state.sync が自 Entity への RPC で永続化する。
                // ここでは「前に乗っていた乗り物があれば自動で降ろす」等、ユーザー単位の
                // 排他制御を RideContext に委譲する。
                handleRideCommand(payload);
            },
            onMessage: (msg) => {
                const m = msg as { type: string; payload: unknown };
                if (m.type === 'position:update') {
                    const { x, y } = m.payload as { x: number; y: number };
                    updatePositionRef.current({ x, y });
                } else {
                    definition.onHostMessage?.(m.type, m.payload, {
                        sendToWorker: (type, payload) =>
                            sendEventRef.current?.({
                                type: 'EVT_CUSTOM',
                                payload: { eventType: type, data: payload },
                            }),
                    });
                }
            },
        },
    });

    sendEventRef.current = sendEvent;

    // ── broadcast ブリッジ（sendEvent 確定後に初期化）─────────────────
    const { onNetworkBroadcast } = useModBroadcast(entityId, sendEvent);
    onNetworkBroadcastRef.current = onNetworkBroadcast;

    // ワールドのスクロール量の供給元を登録する。入力座標をワールド座標へ直すのに使う。
    // workerRevision を deps に入れるのが重要: Worker が作り直されると新しい instanceKey で
    // 登録が null に戻るため、再登録しないとスクロール量が 0 として扱われ、
    // スクロール後に描いた線が指の位置からスクロール量だけずれる。
    // myUserId(接続後に確定) や enabled(権限承認後) の変化で Worker は実際に作り直される。
    // biome-ignore lint/correctness/useExhaustiveDependencies: workerRevision は effect 内で読まないが、Worker 再生成を検知して再登録するためのトリガーとして必要。
    useEffect(() => {
        const el = document.querySelector('[data-scroll-world]');
        if (el) setScrollElement(el);
        return () => setScrollElement(null);
    }, [setScrollElement, workerRevision]);

    useModPresence(definition, users, sendEvent, workerRevision);
    useModEntitySync(definition, entities, sendEvent, workerRevision, entity.entityId);

    // ── レンダー ───────────────────────────────────────────────────
    return (
        <div
            ref={hostDivRef}
            data-entity-type={definition.id}
            data-entity-id={entityId}
            style={{ pointerEvents: 'none' }}
        >
            {definition.canvasTargets?.map((targetId) => (
                <canvas
                    key={targetId}
                    ref={getCanvasRef(targetId)}
                    data-canvas-target={targetId}
                    style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}
                />
            ))}
            {frameTargets.map((targetId) => (
                // biome-ignore lint/a11y/useMediaCaption: mod-managed video
                <video
                    key={targetId}
                    ref={getVideoRef(targetId)}
                    data-media-target={targetId}
                    // preload="auto": ロード後すぐにバッファリングを開始 (デフォルト "metadata" は
                    // duration だけ取って待機するので、再生開始時のもたつきが大きい)。
                    // playsInline: モバイル Safari でフルスクリーン強制を防ぐ。
                    preload="auto"
                    playsInline
                    style={{
                        position: 'absolute',
                        inset: 0,
                        width: '100%',
                        height: '100%',
                        objectFit: 'contain',
                        backgroundColor: '#000',
                        display: 'none',
                        pointerEvents: 'none',
                    }}
                />
            ))}
            {mediaRefs.map((ref) => (
                <MediaSurfacePortal
                    key={ref.field}
                    componentInstanceId={entityId}
                    targetId={ref.field}
                    entityId={ref.entityIds[0]}
                    videoRef={getVideoRef(ref.field)}
                />
            ))}
            {Array.from(vnodes.entries()).map(([targetId, vnode]) => (
                <ModUIMount
                    key={targetId}
                    targetId={targetId}
                    vnode={vnode}
                    sendAction={sendAction}
                    modId={definition.id}
                    style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}
                />
            ))}
        </div>
    );
};
