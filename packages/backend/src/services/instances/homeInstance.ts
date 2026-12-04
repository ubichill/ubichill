import {
    type AccessType,
    canStartInstance,
    DEFAULT_HOME_WORLD_REF,
    type HomeInstanceResponse,
    type HomeSettings,
    type HomeSettingsUpdate,
    type HomeView,
    type Instance,
    type ResolvedWorld,
    type WorldListItem,
} from '@ubichill/shared';
import type { WorldResolution } from '../worlds/worldRegistry';

export interface HomeServiceDeps {
    settings: {
        get(userId: string): Promise<HomeSettings>;
        /** 渡した項目だけ変え、変えた後の設定を返す */
        update(userId: string, changes: Partial<HomeSettings>): Promise<HomeSettings>;
    };
    worlds: {
        resolve(ref: string): Promise<WorldResolution>;
        listItemOf(world: ResolvedWorld): WorldListItem;
    };
    instances: {
        create(worldRef: string, accessType: AccessType, leaderId: string): Promise<Instance | { error: string }>;
    };
    reportPreferredError(error: unknown): void;
}

export type HomeOutcome<T> = { ok: true; value: T } | { ok: false; status: 400 | 403 | 502; error: string };

export interface HomeService {
    view(userId: string): Promise<HomeView>;
    update(userId: string, update: HomeSettingsUpdate): Promise<HomeOutcome<HomeView>>;
    /**
     * ホームの部屋を新しく作る（使い回さない。ホームは一人で入る場所で、前の部屋は空になれば片付く）。
     * useDefault なら設定を無視して既定のワールドで入る。
     */
    ensureInstance(userId: string, options?: { useDefault?: boolean }): Promise<HomeOutcome<HomeInstanceResponse>>;
}

export function createHomeService(deps: HomeServiceDeps): HomeService {
    const viewOf = async (home: HomeSettings): Promise<HomeView> => {
        const resolution = await deps.worlds.resolve(home.worldRef ?? DEFAULT_HOME_WORLD_REF);
        return { ...home, world: resolution.ok ? deps.worlds.listItemOf(resolution.world) : null };
    };

    const createAt = async (
        ref: string,
        accessType: AccessType,
        userId: string,
    ): Promise<Instance | { error: string }> => {
        const resolved = await deps.worlds.resolve(ref);
        if (!resolved.ok || !canStartInstance(resolved.world, userId)) return { error: 'ホームのワールドを開けません' };
        return deps.instances.create(resolved.world.url, accessType, userId);
    };

    return {
        async view(userId) {
            return viewOf(await deps.settings.get(userId));
        },

        async update(userId, update) {
            const resolution = update.worldRef ? await deps.worlds.resolve(update.worldRef) : undefined;
            if (resolution && !resolution.ok) return { ok: false, status: 400, error: resolution.message };
            if (resolution && !canStartInstance(resolution.world, userId)) {
                return { ok: false, status: 403, error: 'ほかの人のプライベートのワールドは、ホームにできません' };
            }
            const saved = await deps.settings.update(userId, {
                // 貼られた共有ページの URL なども正規 URL にそろえて持つ（今いる部屋がホームかを URL で比べるため）
                ...(update.worldRef !== undefined ? { worldRef: resolution ? resolution.world.url : null } : {}),
                ...(update.accessType !== undefined ? { accessType: update.accessType } : {}),
            });
            return { ok: true, value: await viewOf(saved) };
        },

        async ensureInstance(userId, options) {
            const home = await deps.settings.get(userId);
            const ref = options?.useDefault ? DEFAULT_HOME_WORLD_REF : (home.worldRef ?? DEFAULT_HOME_WORLD_REF);
            const preferred = await createAt(ref, home.accessType, userId).catch((error: unknown) => {
                if (ref === DEFAULT_HOME_WORLD_REF) throw error;
                deps.reportPreferredError(error);
                return { error: 'ホームのインスタンスを用意できません' };
            });
            if (!('error' in preferred)) return { ok: true, value: { instance: preferred } };
            if (ref === DEFAULT_HOME_WORLD_REF) return { ok: false, status: 502, error: preferred.error };

            const fallback = await createAt(DEFAULT_HOME_WORLD_REF, home.accessType, userId);
            if ('error' in fallback) return { ok: false, status: 502, error: fallback.error };
            return { ok: true, value: { instance: fallback, fallback: 'unresolvable' } };
        },
    };
}
