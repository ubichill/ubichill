import { COMPONENT_CATEGORIES, type ComponentCategory } from '@ubichill/shared';
import type { AvailableEntityKind } from './entityKinds';

/** 部品の種類の名前（一覧の見出し・ヒエラルキーの説明） */
export const COMPONENT_CATEGORY_LABELS: Readonly<Record<ComponentCategory, string>> = {
    visual: '見た目',
    script: 'スクリプト',
    data: 'データ',
};

/** 追加の一覧の 1 件。名前は表示名、無ければ型の `:` より後ろ。 */
export interface ComponentPickerItem {
    kind: AvailableEntityKind;
    label: string;
}

/** 種類ごとの見出しと、その中の部品 */
export interface ComponentPickerSection {
    category: ComponentCategory;
    label: string;
    items: ComponentPickerItem[];
}

export const componentKindLabel = (kind: AvailableEntityKind): string =>
    kind.displayName ?? (kind.kind.split(':').slice(1).join(':') || kind.kind);

/**
 * Component 追加の一覧（純粋）。種類（見た目・スクリプト・データ）ごとに分け、その中は mod ごと（本体の標準部品を先頭）・
 * 名前順に並べる。絞り込みは名前・型の部分一致（大文字小文字を区別しない）。部品の無い種類は出さない。
 */
export function componentPickerSections(
    kinds: readonly AvailableEntityKind[],
    query: string,
): ComponentPickerSection[] {
    const q = query.trim().toLowerCase();
    const items = kinds
        .map((kind) => ({ kind, label: componentKindLabel(kind) }))
        .filter(({ kind, label }) => !q || label.toLowerCase().includes(q) || kind.kind.toLowerCase().includes(q))
        .sort(
            (a, b) =>
                Number(b.kind.modName === 'core') - Number(a.kind.modName === 'core') ||
                a.kind.modName.localeCompare(b.kind.modName) ||
                a.label.localeCompare(b.label, 'ja'),
        );
    return COMPONENT_CATEGORIES.map((category) => ({
        category,
        label: COMPONENT_CATEGORY_LABELS[category],
        items: items.filter((item) => item.kind.category === category),
    })).filter((section) => section.items.length > 0);
}
