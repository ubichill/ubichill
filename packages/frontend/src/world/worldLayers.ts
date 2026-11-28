import { type ComponentInstance, OVERLAY_BACKDROP, resolveOverlayMode } from '@ubichill/shared';

export interface WorldLayers {
    /** スクロールするワールド */
    worldEntityIds: string[];
    /** 画面に固定した HUD（角・fill） */
    overlayEntityIds: string[];
    /** ワールドの後ろの奥の層 */
    backdropEntityIds: string[];
}

/** Entity を描く層に分ける。順番は元の並びのまま（同じ z の重なり順を変えない）。 */
export function splitByLayer(entities: Iterable<[string, Pick<ComponentInstance, 'overlay'>]>): WorldLayers {
    const layers: WorldLayers = { worldEntityIds: [], overlayEntityIds: [], backdropEntityIds: [] };
    for (const [id, entity] of entities) {
        const mode = resolveOverlayMode(entity.overlay);
        const target =
            mode === OVERLAY_BACKDROP
                ? layers.backdropEntityIds
                : mode === null
                  ? layers.worldEntityIds
                  : layers.overlayEntityIds;
        target.push(id);
    }
    return layers;
}
