import type {
    AvailableComponent,
    ComponentInstance,
    EntityEphemeralPayload,
    EntityPatchPayload,
    ModLock,
    WorldEnvironmentData,
    WorldSnapshotPayload,
} from '@ubichill/shared';
import { DEFAULTS, hiddenGameObjects } from '@ubichill/shared';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useSocket } from './useSocket';

// ============================================
// Types
// ============================================

type CreateEntityInput<T> = Pick<ComponentInstance<T>, 'type' | 'transform' | 'data' | 'entityId' | 'parentEntityId'>;

export interface WorldContextType {
    entities: Map<string, ComponentInstance>;
    ephemeralData: Map<string, unknown>;
    environment: WorldEnvironmentData;
    availableComponents: AvailableComponent[];
    activeMods: string[];
    /** ワールドに焼かれた mod 完全性ロック（あれば）。mod ローダーの hash 照合に使う。 */
    modLock?: ModLock;
    /** ワールドの provenance kind（local/github/...）。lock enforcement の分岐に使う。 */
    worldSourceKind?: string;
    createEntity: <T = Record<string, unknown>>(entity: CreateEntityInput<T>) => Promise<ComponentInstance<T> | null>;
    patchEntity: (entityId: string, patch: EntityPatchPayload['patch']) => void;
    deleteEntity: (entityId: string) => void;
    /** 見えない Entity（GameObject）の ID。見えない親の子孫も含む */
    hiddenEntities: ReadonlySet<string>;
    /** core:switch を押す。切り替わった結果は entity:visibility で届く */
    pressSwitch: (componentId: string) => void;
    /** ワールドのローカル状態をリセット（ロビーに戻る際などに呼ぶ） */
    resetWorld: () => void;
    isConnected: boolean;
}

// ============================================
// Context
// ============================================

export const WorldContext = createContext<WorldContextType | null>(null);

const NO_HIDDEN: ReadonlySet<string> = new Set();

// ============================================
// Provider
// ============================================

export const WorldProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const { socket, isConnected, currentUser } = useSocket();
    const [entities, setEntities] = useState<Map<string, ComponentInstance>>(new Map());
    const [ephemeralData, setEphemeralData] = useState<Map<string, unknown>>(new Map());
    const [environment, setEnvironment] = useState<WorldEnvironmentData>(DEFAULTS.WORLD_ENVIRONMENT);
    const [availableComponents, setAvailableComponents] = useState<AvailableComponent[]>([]);
    const [activeMods, setActiveMods] = useState<string[]>([]);
    const [modLock, setModLock] = useState<ModLock | undefined>(undefined);
    const [worldSourceKind, setWorldSourceKind] = useState<string | undefined>(undefined);
    // インスタンスから届くのは見えないと決めた Entity だけ。子孫は描くときに要るので、ここで一度だけ辿る
    const [hiddenRoots, setHiddenRoots] = useState<ReadonlySet<string>>(NO_HIDDEN);
    const hiddenEntities = useMemo(
        () => (hiddenRoots.size === 0 ? NO_HIDDEN : hiddenGameObjects(entities.values(), hiddenRoots)),
        [entities, hiddenRoots],
    );

    useEffect(() => {
        if (!socket) return;

        // ワールドスナップショットを受信（初期ロード）
        const handleWorldSnapshot = (payload: WorldSnapshotPayload) => {
            const newMap = new Map<string, ComponentInstance>();
            for (const entity of payload.entities) {
                newMap.set(entity.id, entity);
            }
            setEntities(newMap);
            setEnvironment(payload.environment);
            setAvailableComponents(payload.availableComponents);
            setActiveMods(payload.activeMods || []);
            setModLock(payload.lock);
            setWorldSourceKind(payload.sourceKind);
            setHiddenRoots(new Set(payload.hiddenEntities));
        };

        const handleVisibility = (payload: { hiddenEntities: string[] }) => {
            setHiddenRoots(new Set(payload.hiddenEntities));
        };

        // エンティティ作成を受信
        const handleEntityCreated = (entity: ComponentInstance) => {
            setEntities((prev) => {
                const newMap = new Map(prev);
                newMap.set(entity.id, entity);
                return newMap;
            });
        };

        // エンティティパッチを受信（Reliable）
        const handleEntityPatched = (payload: EntityPatchPayload) => {
            setEntities((prev) => {
                const entity = prev.get(payload.entityId);
                if (!entity) return prev;

                const newMap = new Map(prev);
                const updatedEntity: ComponentInstance = {
                    ...entity,
                    ...payload.patch,
                    transform: payload.patch.transform
                        ? { ...entity.transform, ...payload.patch.transform }
                        : entity.transform,
                    data: payload.patch.data
                        ? {
                              ...(entity.data as Record<string, unknown>),
                              ...(payload.patch.data as Record<string, unknown>),
                          }
                        : entity.data,
                };
                newMap.set(payload.entityId, updatedEntity);
                return newMap;
            });
        };

        // エンティティエフェメラルを受信（Volatile）
        const handleEntityEphemeral = (payload: EntityEphemeralPayload) => {
            setEphemeralData((prev) => {
                const newMap = new Map(prev);
                newMap.set(payload.entityId, payload.data);
                return newMap;
            });
        };

        // エンティティ削除を受信
        const handleEntityDeleted = (entityId: string) => {
            setEntities((prev) => {
                const newMap = new Map(prev);
                newMap.delete(entityId);
                return newMap;
            });
            setEphemeralData((prev) => {
                const newMap = new Map(prev);
                newMap.delete(entityId);
                return newMap;
            });
        };

        socket.on('world:snapshot', handleWorldSnapshot);
        socket.on('entity:created', handleEntityCreated);
        socket.on('entity:patched', handleEntityPatched);
        socket.on('entity:ephemeral', handleEntityEphemeral);
        socket.on('entity:deleted', handleEntityDeleted);
        socket.on('entity:visibility', handleVisibility);

        return () => {
            socket.off('world:snapshot', handleWorldSnapshot);
            socket.off('entity:created', handleEntityCreated);
            socket.off('entity:patched', handleEntityPatched);
            socket.off('entity:ephemeral', handleEntityEphemeral);
            socket.off('entity:deleted', handleEntityDeleted);
            socket.off('entity:visibility', handleVisibility);
        };
    }, [socket]);

    const createEntity = useCallback(
        async <T,>({
            type,
            transform,
            data,
            entityId,
            parentEntityId,
        }: CreateEntityInput<T>): Promise<ComponentInstance<T> | null> => {
            if (!socket || !isConnected || !currentUser) return null;

            const payload: Omit<ComponentInstance<T>, 'id'> = {
                type,
                transform,
                data,
                entityId,
                parentEntityId,
                ownerId: socket.id || '',
                lockedBy: null,
            };

            return new Promise((resolve) => {
                socket.emit('entity:create', payload, (response) => {
                    if (response.success && response.entity) {
                        const newEntity = response.entity as ComponentInstance<T>;
                        setEntities((prev) => {
                            const newMap = new Map(prev);
                            newMap.set(newEntity.id, newEntity as unknown as ComponentInstance);
                            return newMap;
                        });
                        resolve(newEntity);
                    } else {
                        console.error('Failed to create entity:', response.error);
                        resolve(null);
                    }
                });
            });
        },
        [socket, isConnected, currentUser],
    );

    const patchEntity = useCallback(
        (entityId: string, patch: EntityPatchPayload['patch']) => {
            if (!socket || !isConnected || !currentUser) return;

            setEntities((prev) => {
                const entity = prev.get(entityId);
                if (!entity) return prev;

                const newMap = new Map(prev);
                const updatedEntity: ComponentInstance = {
                    ...entity,
                    ...patch,
                    transform: patch.transform ? { ...entity.transform, ...patch.transform } : entity.transform,
                    data: patch.data
                        ? { ...(entity.data as Record<string, unknown>), ...(patch.data as Record<string, unknown>) }
                        : entity.data,
                };
                newMap.set(entityId, updatedEntity);
                return newMap;
            });

            socket.emit('entity:patch', { entityId, patch });
        },
        [socket, isConnected, currentUser],
    );

    const deleteEntity = useCallback(
        (entityId: string) => {
            if (!socket || !isConnected || !currentUser) return;

            setEntities((prev) => {
                const newMap = new Map(prev);
                newMap.delete(entityId);
                return newMap;
            });

            socket.emit('entity:delete', entityId);
        },
        [socket, isConnected, currentUser],
    );

    const pressSwitch = useCallback(
        (componentId: string) => {
            if (!socket || !isConnected || !currentUser) return;
            socket.emit('switch:press', { componentId }, (response) => {
                if (!response.success) console.warn('[World] スイッチを押せませんでした:', response.error);
            });
        },
        [socket, isConnected, currentUser],
    );

    const resetWorld = useCallback(() => {
        setEntities(new Map());
        setEphemeralData(new Map());
        setEnvironment(DEFAULTS.WORLD_ENVIRONMENT);
        setAvailableComponents([]);
        setActiveMods([]);
        setModLock(undefined);
        setWorldSourceKind(undefined);
        setHiddenRoots(NO_HIDDEN);
    }, []);

    const contextValue: WorldContextType = useMemo(
        () => ({
            entities,
            ephemeralData,
            environment,
            availableComponents,
            activeMods,
            modLock,
            worldSourceKind,
            createEntity,
            patchEntity,
            deleteEntity,
            hiddenEntities,
            pressSwitch,
            resetWorld,
            isConnected,
        }),
        [
            entities,
            ephemeralData,
            environment,
            availableComponents,
            activeMods,
            modLock,
            worldSourceKind,
            createEntity,
            patchEntity,
            deleteEntity,
            hiddenEntities,
            pressSwitch,
            resetWorld,
            isConnected,
        ],
    );

    return <WorldContext.Provider value={contextValue}>{children}</WorldContext.Provider>;
};

export const useWorld = () => {
    const context = useContext(WorldContext);
    if (!context) {
        throw new Error('useWorld must be used within WorldProvider');
    }
    return context;
};
