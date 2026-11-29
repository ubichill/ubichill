import { type InitialEntity, type WorldDefinition, WorldDefinitionSchema, withInitialEntities } from '@ubichill/shared';
import { drawnBoxesOf, enclosing, keepInside, type StageRect } from './drawnBounds';
import { type EntityPath, flattenForStage, insertEntity } from './entityTree';

/** 親の原点からの位置で、中身が描かれる範囲（描く側と同じ大きさ）。大きさの分かる Entity が無ければ null。 */
export const contentBounds = (entities: readonly InitialEntity[]): StageRect | null =>
    enclosing(flattenForStage(entities).flatMap(drawnBoxesOf));

/** 子として置くときの既定の場所: 親が描かれている範囲の真ん中（親の原点から）。大きさが無ければ親の原点。 */
export function centerOf(parent: InitialEntity): { x: number; y: number } {
    const b = enclosing(drawnBoxesOf({ entity: parent, absX: 0, absY: 0 }));
    return b ? { x: b.x + b.width / 2, y: b.y + b.height / 2 } : { x: 0, y: 0 };
}

// -0 を YAML に書かない
const whole = (value: number): number => Math.round(value) || 0;

// 中身の範囲（parent + offset から size）がワールドに収まる親の位置
const fit = (start: number, size: number, offset: number, limit: number | undefined): number =>
    limit === undefined ? start : keepInside(start + offset, size, limit) - offset;

/**
 * 中身の真ん中が point（ワールド座標）に来る親の位置。ワールドの大きさがあれば、中身がはみ出さないように寄せる。
 * 中身に大きさが無ければ、親を point に置く。
 */
export function placementFor(
    point: { x: number; y: number },
    bounds: StageRect | null,
    worldSize?: { width: number; height: number },
): { x: number; y: number } {
    const b = bounds ?? { x: 0, y: 0, width: 0, height: 0 };
    return {
        x: whole(fit(point.x - b.x - b.width / 2, b.width, b.x, worldSize?.width)),
        y: whole(fit(point.y - b.y - b.height / 2, b.height, b.y, worldSize?.height)),
    };
}

/**
 * プレハブ（置いた一式の親）を parent の子（null ならルート）に足したワールド。版を付け直してから確かめる
 * （奥の層のプレハブを v1alpha1 のワールドに置くと、版を上げる前の検証で断られる）。通らなければ投げる。
 */
export function definitionWithPlaced(
    definition: WorldDefinition,
    parent: EntityPath | null,
    placed: InitialEntity,
): WorldDefinition {
    const entities = insertEntity(definition.spec.initialEntities, parent, placed);
    return WorldDefinitionSchema.parse(withInitialEntities(definition, entities));
}
