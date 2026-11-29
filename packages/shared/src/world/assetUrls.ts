import { CORE_ASSET_URL_FIELDS, isCoreComponentType, resolveAssetUrl } from '@ubichill/core-components';
import type { EntityComponentDef, InitialEntity, WorldDefinition } from '../schemas/world.schema';

/**
 * 定義の中の、相対で書いた素材の URL（サムネイル・背景の画像と動画・本体の部品の画像）を、
 * ワールドの URL（base）を基準に http(s) の URL にする。読む側（部屋・エディタのプレビュー）と、
 * 別の URL に移すとき（コピー）に使う。mod の data は mod の約束なので触らない。
 */
export function resolveWorldAssetUrls(def: WorldDefinition, base: string): WorldDefinition {
    const { thumbnail, environment } = def.spec;
    const resolve = (value: string | undefined) => (value ? resolveAssetUrl(value, base) : value);
    return {
        ...def,
        spec: {
            ...def.spec,
            ...(thumbnail ? { thumbnail: resolveAssetUrl(thumbnail, base) } : {}),
            ...(environment
                ? {
                      environment: {
                          ...environment,
                          ...(environment.backgroundImage
                              ? { backgroundImage: resolve(environment.backgroundImage) }
                              : {}),
                          ...(environment.backgroundVideo
                              ? { backgroundVideo: resolve(environment.backgroundVideo) }
                              : {}),
                      },
                  }
                : {}),
            initialEntities: resolveEntityAssetUrls(def.spec.initialEntities, base),
        },
    };
}

/** Entity（子も）の本体の部品の画像の URL だけを解決する（{@link resolveWorldAssetUrls} の一部。エディタのプレビューが Entity だけ作り直すときに使う） */
export const resolveEntityAssetUrls = (entities: readonly InitialEntity[], base: string): InitialEntity[] =>
    entities.map((entity) => resolveEntity(entity, base));

function resolveEntity(entity: InitialEntity, base: string): InitialEntity {
    return {
        ...entity,
        components: entity.components.map((component) => resolveComponent(component, base)),
        children: entity.children.map((child) => resolveEntity(child, base)),
    };
}

function resolveComponent(component: EntityComponentDef, base: string): EntityComponentDef {
    const fields = isCoreComponentType(component.type) ? CORE_ASSET_URL_FIELDS[component.type] : undefined;
    if (!fields) return component;
    const resolved = fields.flatMap((field) => {
        const value = component.data[field];
        return typeof value === 'string' ? [[field, resolveAssetUrl(value, base)] as const] : [];
    });
    return resolved.length === 0
        ? component
        : { ...component, data: { ...component.data, ...Object.fromEntries(resolved) } };
}
