import { crc32, inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
    concatBytes,
    containsText,
    EBML_MAGIC,
    ebmlSize,
    gradientPng,
    isWebp,
    minimalWebm,
    PNG_SIGNATURE,
    sha256Base64Url,
    startsWith,
} from './media.ts';

const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

/** PNG を塊に分ける（長さ・種類・CRC を確かめる） */
function pngChunks(png: Uint8Array) {
    const chunks: { type: string; data: Uint8Array; crcOk: boolean }[] = [];
    const cursor = { at: PNG_SIGNATURE.length };
    while (cursor.at < png.length) {
        const length = view(png).getUint32(cursor.at);
        const typed = png.subarray(cursor.at + 4, cursor.at + 8 + length);
        const crc = view(png).getUint32(cursor.at + 8 + length);
        chunks.push({
            type: Buffer.from(typed.subarray(0, 4)).toString('latin1'),
            data: typed.subarray(4),
            crcOk: crc32(typed) === crc,
        });
        cursor.at += 12 + length;
    }
    if (cursor.at !== png.length) throw new Error('塊の長さが本文の終わりと合いません');
    return chunks;
}

interface EbmlNode {
    id: number;
    data: Uint8Array;
    children: EbmlNode[];
}

const MASTER_IDS = new Set([0x1a45dfa3, 0x18538067, 0x1549a966, 0x1654ae6b, 0xae, 0xe0]);

/** EBML を木にする。大きさが親の終わりを越える・余るなら投げる（書いた大きさがすべて合っているか） */
function parseEbml(bytes: Uint8Array): EbmlNode[] {
    const nodes: EbmlNode[] = [];
    const cursor = { at: 0 };
    while (cursor.at < bytes.length) {
        const idLength = Math.clz32(bytes[cursor.at] ?? 0) - 23;
        const id = [...bytes.subarray(cursor.at, cursor.at + idLength)].reduce((a, b) => a * 256 + b, 0);
        const sizeAt = cursor.at + idLength;
        const sizeLength = Math.clz32(bytes[sizeAt] ?? 0) - 23;
        const marker = 0x80 >> (sizeLength - 1);
        const size = [(bytes[sizeAt] ?? 0) & (marker - 1), ...bytes.subarray(sizeAt + 1, sizeAt + sizeLength)].reduce(
            (a, b) => a * 256 + b,
            0,
        );
        const start = sizeAt + sizeLength;
        if (start + size > bytes.length) throw new Error(`要素 ${id.toString(16)} が親の終わりを越えます`);
        const data = bytes.subarray(start, start + size);
        nodes.push({ id, data, children: MASTER_IDS.has(id) ? parseEbml(data) : [] });
        cursor.at = start + size;
    }
    return nodes;
}

const find = (nodes: EbmlNode[], path: number[]): EbmlNode | undefined => {
    const [head, ...rest] = path;
    const node = nodes.find((n) => n.id === head);
    return node && rest.length > 0 ? find(node.children, rest) : node;
};
const uint = (node: EbmlNode | undefined) => [...(node?.data ?? [])].reduce((a, b) => a * 256 + b, 0);
const text = (node: EbmlNode | undefined) => Buffer.from(node?.data ?? []).toString('utf8');

describe('gradientPng', () => {
    it('署名・IHDR・IDAT・IEND の順で、どの塊も CRC が合う', () => {
        const png = gradientPng(8, 5);
        expect(startsWith(png, PNG_SIGNATURE)).toBe(true);
        const chunks = pngChunks(png);
        expect(chunks.map((chunk) => chunk.type)).toEqual(['IHDR', 'IDAT', 'IEND']);
        expect(chunks.every((chunk) => chunk.crcOk)).toBe(true);
        const header = view(chunks[0]?.data ?? new Uint8Array(13));
        expect([header.getUint32(0), header.getUint32(4)]).toEqual([8, 5]);
        // 8 ビットの RGB（色の種類 2）・圧縮 0・フィルタ 0・インターレースなし
        expect([...(chunks[0]?.data.subarray(8) ?? [])]).toEqual([8, 2, 0, 0, 0]);
    });

    it('IDAT を展開すると、行ごとにフィルタの 1 バイト + 幅 × 3 バイト', () => {
        const pixels = inflateSync(pngChunks(gradientPng(3, 4))[1]?.data ?? new Uint8Array());
        expect(pixels.length).toBe(4 * (1 + 3 * 3));
        // 左上は (0, 0, 128)、右下は (255, 255, 128)
        expect([...pixels.subarray(0, 4)]).toEqual([0, 0, 0, 128]);
        expect([...pixels.subarray(pixels.length - 3)]).toEqual([255, 255, 128]);
    });

    it('同じ大きさならいつも同じバイト列（ハッシュが走りごとに変わらない）', () => {
        expect(sha256Base64Url(gradientPng(8, 8))).toBe(sha256Base64Url(gradientPng(8, 8)));
        expect(sha256Base64Url(gradientPng(8, 8))).not.toBe(sha256Base64Url(gradientPng(8, 7)));
    });

    it('1x1 も作れる（0 で割らない）', () => {
        const pixels = inflateSync(pngChunks(gradientPng(1, 1))[1]?.data ?? new Uint8Array());
        expect([...pixels]).toEqual([0, 0, 0, 128]);
    });

    it.each([
        [0, 1],
        [1, -1],
        [1.5, 2],
        [Number.NaN, 1],
    ])('%s x %s は断る', (width, height) => {
        expect(() => gradientPng(width, height)).toThrow(RangeError);
    });
});

describe('ebmlSize', () => {
    it.each([
        [0, [0x80]],
        [126, [0xfe]],
        // 127 は 1 バイトだと「大きさが分からない」（全部 1）と同じ形になるので 2 バイトにする
        [127, [0x40, 0x7f]],
        [300, [0x41, 0x2c]],
        [16_382, [0x7f, 0xfe]],
        [16_383, [0x20, 0x3f, 0xff]],
    ])('%i → %j', (size, expected) => {
        expect(ebmlSize(size)).toEqual(expected);
    });

    it.each([-1, 0.5, 2 ** 56])('%s は書けない', (size) => {
        expect(() => ebmlSize(size)).toThrow(RangeError);
    });
});

describe('minimalWebm', () => {
    const webm = minimalWebm({ width: 16, height: 9, title: 'secret-title' });
    const tree = parseEbml(webm);

    it('EBML の頭で始まり、DocType は webm', () => {
        expect(startsWith(webm, EBML_MAGIC)).toBe(true);
        expect(text(find(tree, [0x1a45dfa3, 0x4282]))).toBe('webm');
    });

    it('書いた大きさがすべて合い、Segment の Tracks に映像のトラック（種類 1）と大きさがある', () => {
        const entry = [0x18538067, 0x1654ae6b, 0xae];
        expect(uint(find(tree, [...entry, 0x83]))).toBe(1);
        expect(text(find(tree, [...entry, 0x86]))).toBe('V_VP8');
        expect(uint(find(tree, [...entry, 0xe0, 0xb0]))).toBe(16);
        expect(uint(find(tree, [...entry, 0xe0, 0xba]))).toBe(9);
        expect(tree.map((node) => node.id)).toEqual([0x1a45dfa3, 0x18538067]);
    });

    it('Info の Title に渡した文字を書く（サーバーが消すはずのもの）', () => {
        expect(text(find(tree, [0x18538067, 0x1549a966, 0x7ba9]))).toBe('secret-title');
        expect(uint(find(tree, [0x18538067, 0x1549a966, 0x2ad7b1]))).toBe(1_000_000);
        expect(containsText(webm, 'secret-title')).toBe(true);
    });

    it('長い Title でも大きさを 2 バイト以上で書いて壊れない', () => {
        const long = minimalWebm({ width: 1920, height: 1080, title: 'x'.repeat(500) });
        const parsed = parseEbml(long);
        expect(text(find(parsed, [0x18538067, 0x1549a966, 0x7ba9]))).toHaveLength(500);
        expect(uint(find(parsed, [0x18538067, 0x1654ae6b, 0xae, 0xe0, 0xb0]))).toBe(1920);
    });
});

describe('読む側', () => {
    it('startsWith は頭より短い本文を false にする', () => {
        expect(startsWith(new Uint8Array([0x1a, 0x45]), EBML_MAGIC)).toBe(false);
        expect(startsWith(new Uint8Array(), [])).toBe(true);
    });

    it('isWebp は RIFF と WEBP の両方を見る', () => {
        const riff = (kind: string) => concatBytes([Buffer.from('RIFF'), [0, 0, 0, 0], Buffer.from(kind)]);
        expect(isWebp(riff('WEBP'))).toBe(true);
        expect(isWebp(riff('WAVE'))).toBe(false);
        expect(isWebp(Buffer.from('RIFF'))).toBe(false);
    });

    it('sha256Base64Url は base64url（+ / = を使わない）', () => {
        expect(sha256Base64Url(new Uint8Array())).toBe('47DEQpj8HBSa-_TImW-5JCeuQeRkm5NMpJWZG3hSuFU');
    });
});
