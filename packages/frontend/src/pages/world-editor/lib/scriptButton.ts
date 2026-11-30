/**
 * ワープ・スイッチは自分では描かず、同じ Entity のボタンにした UI（`core:ui` の `button: true`）を押したときに動く（純粋）。
 * エディタで足すとき、押すボタンが無ければ一緒に用意し、無いままの Entity は問題として知らせる。
 */
import { CORE_COMPONENT_TYPES } from '@ubichill/core-components';
import type { ComponentCategory, EntityComponentDef, InitialEntity } from '@ubichill/shared';
import { hasUiButton } from '../../../world/entityButton';
import { buildUniqueEntityId } from './entityTree';

/** 押すボタンが要るスクリプトと、その名前（ポータルは無ければ自分の丸い窓を出すので入れない） */
const BUTTON_SCRIPTS: ReadonlyMap<string, string> = new Map([
    [CORE_COMPONENT_TYPES.warp, 'ワープ'],
    [CORE_COMPONENT_TYPES.switch, 'スイッチ'],
]);

export const needsButton = (type: string): boolean => BUTTON_SCRIPTS.has(type);

/** Entity にボタンにした UI があるか（部屋と同じ判定） */
export function entityHasButton(entity: InitialEntity): boolean {
    const parts = entity.components.map((c, index) => ({
        id: String(index),
        type: c.type,
        data: c.data,
        entityId: entity.id,
    }));
    return hasUiButton(parts, entity.id);
}

/** 何も描かない Entity に足すボタン（UI を置いたときの四角に、スクリプトの名前を入れる） */
const labeledButton = (text: string): Record<string, unknown> => ({
    text,
    size: 20,
    bold: true,
    fill: '#ffffff',
    border: '#1b2a44',
    radius: 12,
    button: true,
});

/**
 * scriptType を足す前に、押すボタンを用意する。すでにあれば何もしない。
 * - 看板などの UI があれば、最初の UI を押せるようにする
 * - 絵（見た目の部品）があれば、塗りなしのボタンを重ねて絵を押せるようにする
 * - 何も描かない Entity には、名前の入った白い四角のボタンを足す
 */
export function withButtonFor(
    entity: InitialEntity,
    scriptType: string,
    categoryOf: (type: string) => ComponentCategory | undefined,
): InitialEntity {
    const name = BUTTON_SCRIPTS.get(scriptType);
    if (!name || entityHasButton(entity)) return entity;
    const uiIndex = entity.components.findIndex((c) => c.type === CORE_COMPONENT_TYPES.ui);
    if (uiIndex !== -1) {
        return {
            ...entity,
            components: entity.components.map((c, i) =>
                i === uiIndex ? { ...c, data: { ...(c.data ?? {}), button: true } } : c,
            ),
        };
    }
    const drawn = entity.components.some((c) => categoryOf(c.type) === 'visual');
    const takenIds = entity.components.map((c) => c.id).filter((id): id is string => !!id);
    const button: EntityComponentDef = {
        id: buildUniqueEntityId('ui', takenIds),
        type: CORE_COMPONENT_TYPES.ui,
        data: drawn ? { button: true } : labeledButton(name),
    };
    return { ...entity, components: [...entity.components, button] };
}

/** ボタンが無くて押せないワープ・スイッチを持つ Entity（子の奥まで）。前の版のワールドや、UI を消したとき */
export function findButtonlessScripts(
    entities: readonly InitialEntity[],
): Array<{ entityId: string; message: string }> {
    return entities.flatMap((entity) => {
        const names = [...new Set(entity.components.flatMap((c) => BUTTON_SCRIPTS.get(c.type) ?? []))];
        const own =
            names.length > 0 && !entityHasButton(entity)
                ? [
                      {
                          entityId: entity.id,
                          message: `${names.join('・')}を押すボタンがありません。UI を足して「ボタンにする」をオンにしてください`,
                      },
                  ]
                : [];
        return [...own, ...findButtonlessScripts(entity.children ?? [])];
    });
}
