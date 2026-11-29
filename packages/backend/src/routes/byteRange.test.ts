import { describe, expect, it } from 'vitest';
import { chunkOffsets, parseByteRange } from './byteRange';

describe('parseByteRange', () => {
    it.each([
        ['bytes=0-', 100, { kind: 'partial', start: 0, end: 99 }],
        ['bytes=0-0', 100, { kind: 'partial', start: 0, end: 0 }],
        ['bytes=0-1', 100, { kind: 'partial', start: 0, end: 1 }],
        ['bytes=10-19', 100, { kind: 'partial', start: 10, end: 19 }],
        ['bytes=99-99', 100, { kind: 'partial', start: 99, end: 99 }],
        // 終わりがファイルを越えたら最後までにする
        ['bytes=90-1000', 100, { kind: 'partial', start: 90, end: 99 }],
        ['bytes=-10', 100, { kind: 'partial', start: 90, end: 99 }],
        ['bytes=-1000', 100, { kind: 'partial', start: 0, end: 99 }],
        ['BYTES=5-6', 100, { kind: 'partial', start: 5, end: 6 }],
        ['  bytes=5-6  ', 100, { kind: 'partial', start: 5, end: 6 }],
    ] as const)('%s（大きさ %d）', (header, size, expected) => {
        expect(parseByteRange(header, size)).toEqual(expected);
    });

    it.each([
        ['bytes=100-', 100],
        ['bytes=100-200', 100],
        ['bytes=-0', 100],
        ['bytes=0-', 0],
        ['bytes=-5', 0],
        ['bytes=99999999999999999999-', 100],
    ])('ファイルの外（%s・大きさ %d）は満たせない（416）', (header, size) => {
        expect(parseByteRange(header, size)).toEqual({ kind: 'unsatisfiable' });
    });

    it.each([
        undefined,
        '',
        'bytes=',
        'bytes=-',
        'bytes=5-4',
        'bytes=0-1,5-6',
        'bytes=1-2-3',
        'bytes=-1-2',
        'bytes=a-b',
        'bytes=+1-2',
        'bytes=1.5-2',
        'items=0-1',
        'bytes 0-1',
    ])('読めない・複数・知らない単位（%s）は無視して全部', (header) => {
        expect(parseByteRange(header, 100)).toEqual({ kind: 'whole' });
    });
});

describe('chunkOffsets', () => {
    it('範囲を決まった大きさに分け、端数も 1 つに数える。ちょうど割り切れるときに余計な 1 つを足さない', () => {
        expect(chunkOffsets(0, 9, 4)).toEqual([0, 4, 8]);
        expect(chunkOffsets(0, 7, 4)).toEqual([0, 4]);
        expect(chunkOffsets(5, 5, 4)).toEqual([5]);
        expect(chunkOffsets(10, 19, 100)).toEqual([10]);
    });
});
