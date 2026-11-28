import { describe, expect, it } from 'vitest';
import { applyEdits } from './byteEdits';
import {
    concat,
    contains,
    EBML_ID as E,
    ebmlHeader,
    el,
    elUnknown,
    indexOf,
    sampleWebm,
    tags,
    tracks,
    uint,
} from './videoFixtures';
import { isEbml, scanWebm, voidHeader } from './webm';

function scrubbed(bytes: Uint8Array) {
    const scan = scanWebm(bytes);
    if (!scan.ok) throw new Error(`読めなかった: ${scan.message}`);
    return { ...scan, out: applyEdits(bytes, scan.edits) };
}

/** 要素の頭（ID・大きさ）を読む。テストで書き換えた後の形を見る */
function headerAt(bytes: Uint8Array, at: number): { id: number; end: number } {
    const idLength = 8 - Math.floor(Math.log2(bytes[at] ?? 1));
    const id = [...bytes.subarray(at, at + idLength)].reduce((a, b) => a * 256 + b, 0);
    const first = bytes[at + idLength] ?? 0;
    const sizeLength = 8 - Math.floor(Math.log2(first));
    const digits = [
        first & ((0x80 >> (sizeLength - 1)) - 1),
        ...bytes.subarray(at + idLength + 1, at + idLength + sizeLength),
    ];
    const size = digits.reduce((a, b) => a * 256 + b, 0);
    return { id, end: at + idLength + sizeLength + size };
}

const SECRETS = ['+35.6895', 'LOCATION', 'my secret trip', 'secretjpeg'];

describe('scanWebm', () => {
    it('大きさの分からない Segment・Cluster の後ろの Tags・Attachments を同じ長さの Void にし、映像の大きさを読む', () => {
        const bytes = sampleWebm();
        for (const secret of SECRETS) expect(contains(bytes, secret)).toBe(true);
        const { out, width, height } = scrubbed(bytes);
        expect({ width, height }).toEqual({ width: 640, height: 360 });
        expect(out.length).toBe(bytes.length);
        for (const secret of SECRETS) expect(contains(out, secret)).toBe(false);
        // 映像のブロックは同じ場所に残る（Cues の位置が変わらない）
        expect(indexOf(out, 'FRAMEDATA')).toBe(indexOf(bytes, 'FRAMEDATA'));
        expect(indexOf(out, 'FRAME2')).toBe(indexOf(bytes, 'FRAME2'));
        // 消してよいものだけを消す
        expect(contains(out, 'KeptMuxer')).toBe(true);
        expect(contains(out, 'KeptWriter')).toBe(true);

        // Tags があった場所は、同じ終わりの Void
        const tagsAt = indexOf(bytes, '+35.6895') - 30;
        const tagsStart = [...bytes.keys()].findLast(
            (at) => at <= tagsAt + 30 && headerAt(bytes, at).id === E.tags && bytes[at] === 0x12,
        );
        if (tagsStart === undefined) throw new Error('Tags が見つからない');
        expect(headerAt(out, tagsStart)).toEqual({ id: E.void, end: headerAt(bytes, tagsStart).end });
    });

    it('Info の Title・DateUTC と CRC-32、SeekHead の Tags を指す Seek を Void にする。Info を指す Seek は残す', () => {
        const bytes = sampleWebm();
        const { out } = scrubbed(bytes);
        const date = indexOf(bytes, 'my secret trip') + 'my secret trip'.length;
        // DateUTC（0x4461）・CRC-32（0xBF）の頭が Void（0xEC）になる
        expect(bytes[date]).toBe(0x44);
        expect(out[date]).toBe(0xec);
        const crc = date + 2 + 1 + 8;
        expect(bytes[crc]).toBe(0xbf);
        expect(out[crc]).toBe(0xec);

        const tagsSeekId = Buffer.from(uint(E.tags));
        const infoSeekId = Buffer.from(uint(E.info));
        // Tags の ID は SeekHead の中と Tags の頭にあり、どちらも消える
        expect(Buffer.from(bytes).indexOf(tagsSeekId)).not.toBe(Buffer.from(bytes).lastIndexOf(tagsSeekId));
        expect(Buffer.from(out).includes(tagsSeekId)).toBe(false);
        expect(Buffer.from(out).includes(infoSeekId)).toBe(true);
    });

    it('書き換えた結果をもう一度確かめても変わらない', () => {
        const { out } = scrubbed(sampleWebm());
        expect(Buffer.from(scrubbed(out).out).equals(Buffer.from(out))).toBe(true);
    });

    it('大きさの分かる Segment・Cluster（ファイルの終わりちょうどで終わる）も読む', () => {
        const bytes = sampleWebm({ unknownSizes: false });
        const { out } = scrubbed(bytes);
        for (const secret of SECRETS) expect(contains(out, secret)).toBe(false);
    });

    it('大きさを必要より長く（8 バイトで）書いた Tags も、同じ長さの Void にする', () => {
        const longTags = tags('+12.3+45.6', 8);
        const bytes = concat(ebmlHeader(), el(E.segment, tracks({ width: 4, height: 4 }), longTags));
        const { out } = scrubbed(bytes);
        expect(contains(out, '+12.3')).toBe(false);
        const at = bytes.length - longTags.length;
        expect(headerAt(out, at)).toEqual({ id: E.void, end: bytes.length });
    });

    it('メタデータだけが違う同じ長さの動画は、消すと同じ中身になる', () => {
        const a = scrubbed(sampleWebm({ title: 'trip to kyoto' })).out;
        const b = scrubbed(sampleWebm({ title: 'trip to osaka' })).out;
        expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
    });

    it.each([
        ['子が親の終わりを越える', concat(ebmlHeader(), el(E.segment, el(E.tracks, [0xae, 0x85, 1, 2])))],
        ['Tags の大きさが分からない', concat(ebmlHeader(), el(E.segment, elUnknown(E.tags, el(0x7373, 'x'))))],
        ['ID の途中で切れる', concat(ebmlHeader(), [0x18, 0x53])],
        ['大きさの途中で切れる', concat(ebmlHeader(), [0x18, 0x53, 0x80, 0x67, 0x40])],
        ['ID の先頭が 0', concat(ebmlHeader(), [0x00, 0x81, 0x00])],
        [
            '大きさの分かる Segment の後ろにごみ',
            concat(ebmlHeader(), el(E.segment, tracks({ width: 4, height: 4 })), [0x42, 0x82, 0x81]),
        ],
        ['Segment が無い', ebmlHeader()],
        ['EBML の頭が途中で切れる', ebmlHeader().subarray(0, 10)],
        [
            '大きさの分からない Cluster の中で切れる',
            concat(
                ebmlHeader(),
                elUnknown(E.segment, tracks({ width: 4, height: 4 }), elUnknown(E.cluster, [0xa3, 0x88, 1])),
            ),
        ],
    ])('壊れた形（%s）は読めないと返す', (_label, bytes) => {
        expect(scanWebm(bytes)).toMatchObject({ ok: false, code: 'undecodable' });
    });

    it('とても長い DocType でも落ちずに断る', () => {
        const bytes = concat(ebmlHeader('w'.repeat(1_000_000)), el(E.segment, tracks({ width: 4, height: 4 })));
        expect(scanWebm(bytes)).toMatchObject({ ok: false, code: 'unsupported' });
    });

    it('Matroska（DocType が webm でない）は断る', () => {
        const bytes = concat(ebmlHeader('matroska'), el(E.segment, tracks({ width: 4, height: 4 })));
        expect(scanWebm(bytes)).toMatchObject({
            ok: false,
            code: 'unsupported',
            message: expect.stringContaining('MKV'),
        });
    });

    it('映像の track が無い（音声だけ・幅が 0）なら断る', () => {
        expect(scanWebm(sampleWebm({ video: null }))).toMatchObject({ ok: false, code: 'unsupported' });
        expect(scanWebm(sampleWebm({ video: { width: 0, height: 360 } }))).toMatchObject({
            ok: false,
            code: 'unsupported',
        });
    });
});

describe('voidHeader', () => {
    it.each([2, 3, 9, 128, 129, 130, 16_384, 16_385, 16_386, 2_097_153, 2_097_154, 50 * 1024 * 1024])(
        '長さ %d の Void を、ちょうどその長さで書ける（大きさの数の長さが切り替わる境目も）',
        (length) => {
            const header = voidHeader(length);
            const bytes = new Uint8Array(length);
            bytes.set(header);
            expect(headerAt(bytes, 0)).toEqual({ id: E.void, end: length });
            // 大きさが分からない（全部 1）の形にはならない
            expect(header.slice(1).every((b, n) => (n === 0 ? (b & 0x7f) === 0x7f : b === 0xff))).toBe(false);
        },
    );

    it('長さ 1 以下は作れない', () => {
        expect(() => voidHeader(1)).toThrow(RangeError);
        expect(() => voidHeader(0)).toThrow(RangeError);
    });
});

describe('isEbml', () => {
    it('先頭の 4 バイトだけで決める', () => {
        expect(isEbml(sampleWebm())).toBe(true);
        expect(isEbml(Uint8Array.from([0x1a, 0x45, 0xdf]))).toBe(false);
        expect(isEbml(Uint8Array.from([0x00, 0x00, 0x00, 0x20, 0x66, 0x74, 0x79, 0x70]))).toBe(false);
    });
});
