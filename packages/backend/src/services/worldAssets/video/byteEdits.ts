/**
 * 動画のメタデータを消すための書き換え。どれも大きさを変えない（ほかの箱・要素の位置がずれないので、
 * MP4 の stco/co64・WebM の Cues を直さずに済む）。読むのは mp4.ts・webm.ts、当てるのは {@link applyEdits}。
 */

export type ByteEdit = { kind: 'zero'; at: number; length: number } | { kind: 'write'; at: number; bytes: Uint8Array };

export const zeroed = (at: number, length: number): ByteEdit => ({ kind: 'zero', at, length });
export const written = (at: number, bytes: Uint8Array): ByteEdit => ({ kind: 'write', at, bytes });

/**
 * 書き換えた写しを返す（元は変えない）。0 で埋めてから書く（重なっていても、置き換えた箱の頭が残る）。
 * 範囲の外にはみ出す分は捨てる。
 */
export function applyEdits(bytes: Uint8Array, edits: readonly ByteEdit[]): Uint8Array {
    const out = bytes.slice();
    const clamp = (at: number, length: number) => {
        const start = Math.max(0, Math.min(at, out.length));
        return { start, end: Math.max(start, Math.min(at + length, out.length)) };
    };
    for (const edit of edits) {
        if (edit.kind !== 'zero') continue;
        const { start, end } = clamp(edit.at, edit.length);
        out.fill(0, start, end);
    }
    for (const edit of edits) {
        if (edit.kind !== 'write') continue;
        const { start, end } = clamp(edit.at, edit.bytes.length);
        out.set(edit.bytes.subarray(0, end - start), start);
    }
    return out;
}

export const readU32 = (bytes: Uint8Array, at: number): number =>
    (bytes[at] ?? 0) * 0x1000000 + ((bytes[at + 1] ?? 0) << 16) + ((bytes[at + 2] ?? 0) << 8) + (bytes[at + 3] ?? 0);

/** 64 ビットの数（2^53 を越える値は正確でないが、ファイルの大きさと比べるだけなので足りる） */
export const readU64 = (bytes: Uint8Array, at: number): number =>
    readU32(bytes, at) * 0x100000000 + readU32(bytes, at + 4);

export const readI32 = (bytes: Uint8Array, at: number): number => readU32(bytes, at) | 0;

const latin1 = new TextDecoder('latin1');

/** 1 バイト 1 文字で読む（箱の種類の © は 0xA9 の 1 バイト）。長くても引数の数で落ちない */
export const ascii = (bytes: Uint8Array, at: number, length: number): string =>
    latin1.decode(bytes.subarray(at, at + length));
