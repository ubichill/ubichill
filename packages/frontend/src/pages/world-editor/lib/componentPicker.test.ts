import { describe, expect, it } from 'vitest';
import { componentPickerSections } from './componentPicker';
import { type AvailableEntityKind, CORE_ENTITY_KINDS } from './entityKinds';

const kind = (type: string, extra: Partial<AvailableEntityKind> = {}): AvailableEntityKind => ({
    modName: type.split(':')[0] ?? type,
    kind: type,
    suggestSize: false,
    viewKind: 'jsx',
    category: 'visual',
    ...extra,
});

const flat = (kinds: readonly AvailableEntityKind[], query: string) =>
    componentPickerSections(kinds, query).flatMap((section) => section.items.map((item) => item.kind.kind));

describe('componentPickerSections', () => {
    const kinds = [kind('pen:tray'), kind('danmaku:wall'), kind('core:ui'), kind('pen:pen', { displayName: 'ペン' })];

    it('種類の中は、本体の標準部品を先頭に、mod ごと・名前順に並べる', () => {
        expect(flat(kinds, '')).toEqual(['core:ui', 'danmaku:wall', 'pen:tray', 'pen:pen']);
    });

    it('名前は表示名、無ければ型の後ろ半分', () => {
        expect(componentPickerSections(kinds, '')[0]?.items.map((i) => i.label)).toEqual([
            'ui',
            'wall',
            'tray',
            'ペン',
        ]);
    });

    it('名前・型の部分一致で絞り込み、部品が残らない種類は見出しごと出さない', () => {
        expect(flat(kinds, 'ペン')).toEqual(['pen:pen']);
        expect(flat(kinds, ' PEN: ')).toEqual(['pen:tray', 'pen:pen']);
        expect(componentPickerSections(kinds, 'none')).toEqual([]);
    });

    it('見た目・スクリプト・データの順に分ける（並べた順や mod の順によらない）', () => {
        const mixed = [
            kind('feed:x', { category: 'data' }),
            kind('a:go', { category: 'script' }),
            kind('a:look'),
            kind('core:feed', { category: 'data' }),
        ];
        expect(componentPickerSections(mixed, '').map((s) => [s.label, s.items.map((i) => i.kind.kind)])).toEqual([
            ['見た目', ['a:look']],
            ['スクリプト', ['a:go']],
            ['データ', ['core:feed', 'feed:x']],
        ]);
    });

    it('本体の部品はどれかの種類に入り、見た目・スクリプト・データのどれも 1 つ以上ある', () => {
        const sections = componentPickerSections(CORE_ENTITY_KINDS, '');
        expect(sections.map((s) => s.category)).toEqual(['visual', 'script', 'data']);
        expect(sections.flatMap((s) => s.items)).toHaveLength(CORE_ENTITY_KINDS.length);
    });

    it('本体の部品の分け方: 描くものは見た目、押して動くものはスクリプト、描かずに読まれるものはデータ', () => {
        const names = (category: string) =>
            CORE_ENTITY_KINDS.filter((k) => k.category === category)
                .map((k) => k.kind)
                .sort();
        expect(names('visual')).toEqual(['core:image', 'core:text', 'core:ui', 'core:video']);
        expect(names('script')).toEqual(['core:portal', 'core:remix', 'core:switch', 'core:warp']);
        expect(names('data')).toEqual(['core:collider', 'core:feed', 'core:spawn']);
    });
});
