import { describe, expect, it } from 'vitest';
import { displayedFieldValue, snapToStep } from './fieldValues';

describe('displayedFieldValue', () => {
    it('data にある値をそのまま出す（空文字・null も含む）', () => {
        expect(displayedFieldValue({ type: 'string', default: 'x' }, { title: '' }, 'title')).toBe('');
        expect(displayedFieldValue({ type: 'entityRef', default: 'tv' }, { screen: null }, 'screen')).toBeNull();
    });

    it('data に無い参照は既定値を出さず空にする（配送は data しか読まない）', () => {
        expect(displayedFieldValue({ type: 'entityRef', default: 'tv' }, {}, 'screen')).toBeNull();
        expect(displayedFieldValue({ type: 'entityRefArray', default: ['a'] }, {}, 'panels')).toEqual([]);
    });

    it('参照でないフィールドは既定値を出す', () => {
        expect(displayedFieldValue({ type: 'number', default: 3 }, {}, 'speed')).toBe(3);
        expect(displayedFieldValue({ type: 'enum', options: ['a', 'b'] }, {}, 'mode')).toBe('a');
    });

    it('プロトタイプのキー（toString など）を data にある値と取り違えない', () => {
        expect(displayedFieldValue({ type: 'entityRef' }, {}, 'toString')).toBeNull();
    });
});

describe('snapToStep', () => {
    it('整数だけの欄（刻み 1）は丸める（1.5 で部品の data 全体を不正にしない）', () => {
        expect(snapToStep(1.5, 1, 1)).toBe(2);
        expect(snapToStep(2.4, 1, 1)).toBe(2);
    });

    it('小数の刻みは、その桁で丸める（浮動小数の端数を残さない）', () => {
        expect(snapToStep(0.30000000000000004, 0.1, 0)).toBe(0.3);
        expect(snapToStep(0.26, 0.1, undefined)).toBe(0.3);
    });

    it('刻みは min から数える', () => {
        expect(snapToStep(4, 5, 2)).toBe(2);
        expect(snapToStep(5, 5, 2)).toBe(7);
    });

    it('刻みが無い・0 以下なら変えない', () => {
        expect(snapToStep(1.234, undefined, 0)).toBe(1.234);
        expect(snapToStep(1.234, 0, 0)).toBe(1.234);
    });
});
