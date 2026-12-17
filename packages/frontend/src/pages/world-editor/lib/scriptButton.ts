/**
 * ワープ・スイッチは自分では描かず、同じ Entity のボタンにした UI（`core:ui` の `button: true`）を押したときに動く（純粋）。
 * エディタで足すとき、押すボタンが無ければ一緒に用意し、無いままの Entity は問題として知らせる。
 */
import { CORE_COMPONENT_TYPES } from '@ubichill/core-components';
import type { ComponentCategory, EntityComponentDef, InitialEntity } from '@ubichill/shared';
import { hasUiButton } from '../../../world/entityButton';
import { buildUniqueEntityId } from './entityTree';

/**
 * 押すボタンが要るスクリプトの名前と、何も描かない Entity に足すボタンの文字（ポータルは無ければ自分の丸い窓を出すので入れない）。
 * リミックスの文字は、ワールドの詳細の「コピーして編集」にそろえる。
 */
const BUTTON_SCRIPTS: ReadonlyMap<string, { name: string; buttonText: string }> = new Map([
    [CORE_COMPONENT_TYPES.warp, { name: 'ワープ', buttonText: 'ワープ' }],
    [CORE_COMPONENT_TYPES.switch, { name: 'スイッチ', buttonText: 'スイッチ' }],
    [CORE_COMPONENT_TYPES.remix, { name: 'リミックス', buttonText: 'コピーして編集' }],
]);

/** 上に塗りなしのボタンを重ねても、押す以外の操作を奪わない絵 */
const STILL_VISUALS: ReadonlySet<string> = new Set([CORE_COMPONENT_TYPES.image, CORE_COMPONENT_TYPES.text]);

export const needsButton = (type: string): boolean => BUTTON_SCRIPTS.has(type);

/** 部品の型から種類を引く（エディタが知っている部品の一覧から） */
export function categoryLookup(
    kinds: ReadonlyArray<{ kind: string; category: ComponentCategory }>,
): (type: string) => ComponentCategory | undefined {
    const byType = new Map(kinds.map((k) => [k.kind, k.category]));
    return (type) => byType.get(type);
}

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

/** 自分で足す UI のデータ。null なら足さない（作者に任せ、ボタンが無いことは問題として知らせる） */
function newButtonData(
    entity: InitialEntity,
    text: string,
    categoryOf: (type: string) => ComponentCategory | undefined,
): Record<string, unknown> | null {
    // ポータルは UI のボタンがあると丸い窓を名札に替えるので、足すと見た目が変わる
    if (entity.components.some((c) => c.type === CORE_COMPONENT_TYPES.portal)) return null;
    const still = entity.components.some((c) => STILL_VISUALS.has(c.type));
    // 動画・mod の見た目（種類の分からない mod も）は、上に何を重ねても操作か見た目を奪う
    const busy = entity.components.some((c) => {
        if (STILL_VISUALS.has(c.type)) return false;
        const category = categoryOf(c.type);
        return category !== 'script' && category !== 'data';
    });
    if (busy) return null;
    return still ? { button: true } : labeledButton(text);
}

/**
 * scriptType を足す前に、押すボタンを用意する。すでにあれば何もしない。
 * - 看板などの UI があれば、最初の UI を押せるようにする
 * - イメージ・テキストだけなら、塗りなしのボタンを重ねて絵を押せるようにする
 * - 何も描かない Entity には、text（無ければスクリプトごとの文字）の入った白い四角のボタンを足す
 * - ポータル・動画・mod の見た目があれば足さない
 */
export function withButtonFor(
    entity: InitialEntity,
    scriptType: string,
    categoryOf: (type: string) => ComponentCategory | undefined,
    text = '',
): InitialEntity {
    const script = BUTTON_SCRIPTS.get(scriptType);
    if (!script || entityHasButton(entity)) return entity;
    const uiIndex = entity.components.findIndex((c) => c.type === CORE_COMPONENT_TYPES.ui);
    if (uiIndex !== -1) {
        return {
            ...entity,
            components: entity.components.map((c, i) =>
                i === uiIndex ? { ...c, data: { ...(c.data ?? {}), button: true } } : c,
            ),
        };
    }
    const data = newButtonData(entity, text.trim() || script.buttonText, categoryOf);
    if (!data) return entity;
    const takenIds = entity.components.map((c) => c.id).filter((id): id is string => !!id);
    const button: EntityComponentDef = { id: buildUniqueEntityId('ui', takenIds), type: CORE_COMPONENT_TYPES.ui, data };
    return { ...entity, components: [...entity.components, button] };
}

/**
 * ボタンの無いワープ・スイッチ（前の版で作ったワールド）に、押すボタンを足す。
 * 前の版で出ていた標準のボタンと同じ文字（スクリプトの label、無ければ名前）にする。足せなければそのまま返す。
 */
export function withScriptButton(
    entity: InitialEntity,
    categoryOf: (type: string) => ComponentCategory | undefined,
): InitialEntity {
    const script = entity.components.find((c) => BUTTON_SCRIPTS.has(c.type));
    if (!script) return entity;
    const label = script.data?.label;
    return withButtonFor(entity, script.type, categoryOf, typeof label === 'string' ? label : '');
}

/** ボタンが無くて押せないワープ・スイッチを持つ Entity（子の奥まで）。前の版のワールドや、UI を消したとき */
export function findButtonlessScripts(
    entities: readonly InitialEntity[],
): Array<{ entityId: string; message: string }> {
    return entities.flatMap((entity) => {
        const names = [...new Set(entity.components.flatMap((c) => BUTTON_SCRIPTS.get(c.type)?.name ?? []))];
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
