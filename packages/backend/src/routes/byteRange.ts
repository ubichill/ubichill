/**
 * Range（`bytes=...`）の読み方（RFC 9110 14.1.2）。動画の要素は範囲を分けて何度も取りに来る（Safari は Range が無いと再生しない）。
 * 読めない・複数の範囲・知らない単位は無視して全部を返す（RFC はそれを許す）。範囲がファイルの外なら 416。
 */
export type ByteRange = { kind: 'whole' } | { kind: 'partial'; start: number; end: number } | { kind: 'unsatisfiable' };

const SINGLE_RANGE = /^bytes=(\d*)-(\d*)$/i;

export function parseByteRange(header: string | undefined, size: number): ByteRange {
    const match = header ? SINGLE_RANGE.exec(header.trim()) : null;
    const first = match?.[1] ?? '';
    const last = match?.[2] ?? '';
    if (!match || (first === '' && last === '')) return { kind: 'whole' };
    if (first === '') {
        // 終わりから N バイト。0 バイトは満たせない
        const suffix = Number(last);
        return suffix === 0 || size === 0
            ? { kind: 'unsatisfiable' }
            : { kind: 'partial', start: Math.max(0, size - suffix), end: size - 1 };
    }
    const start = Number(first);
    // 終わりが始まりより前なのは読めない範囲（無視する）。始まりがファイルの外なのは満たせない範囲
    if (last !== '' && Number(last) < start) return { kind: 'whole' };
    if (start >= size) return { kind: 'unsatisfiable' };
    return { kind: 'partial', start, end: last === '' ? size - 1 : Math.min(Number(last), size - 1) };
}

/** [start, end] を step バイトずつに分けた始まりの位置 */
export const chunkOffsets = (start: number, end: number, step: number): number[] =>
    Array.from({ length: Math.ceil((end + 1 - start) / step) }, (_, n) => start + n * step);
