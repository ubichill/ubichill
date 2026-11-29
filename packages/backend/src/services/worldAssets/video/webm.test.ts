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
    otherTrack,
    sampleWebm,
    tags,
    tracks,
    uint,
} from './videoFixtures';
import { isEbml, scanWebm, voidHeader, WEBM_LIMITS } from './webm';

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

const SECRETS = [
    '+35.6895',
    'LOCATION',
    'my secret trip',
    'secretjpeg',
    'secret-file.webm',
    'Secret Mic',
    'Secret Cam',
    'secret chapter',
];

const EMPTY_TAGS = [0x12, 0x54, 0xc3, 0x67, 0x80];

/** 映像のトラックと、Segment の直下に count 個の空の Tags（引数を展開せずに並べる） */
const manyTags = (count: number) =>
    concat(
        ebmlHeader(),
        el(
            E.segment,
            tracks({ width: 4, height: 4 }),
            new Uint8Array(count * EMPTY_TAGS.length).map((_, n) => EMPTY_TAGS[n % EMPTY_TAGS.length] ?? 0),
        ),
    );

/** 名前の無い映像のトラック（書き換えを数えるテストで、ほかの書き換えを混ぜない） */
const namelessVideo = el(
    E.tracks,
    el(E.trackEntry, el(E.trackType, uint(1)), el(E.video, el(E.pixelWidth, uint(4)), el(E.pixelHeight, uint(4)))),
);

/** 要素 element を count 個、残す要素 kept と交互に並べる（隣り合わないので 1 つの Void にまとめられない） */
const interleaved = (count: number, element: Uint8Array, kept: Uint8Array) =>
    Uint8Array.from({ length: count * (element.length + kept.length) }, (_, k) => {
        const at = k % (element.length + kept.length);
        return (at < element.length ? element[at] : kept[at - element.length]) ?? 0;
    });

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

        // Tags があった場所は Void。後ろに続く Attachments・Chapters とまとめて、Segment の終わりまでの 1 つになる
        const tagsAt = indexOf(bytes, '+35.6895') - 30;
        const tagsStart = [...bytes.keys()].findLast(
            (at) => at <= tagsAt + 30 && headerAt(bytes, at).id === E.tags && bytes[at] === 0x12,
        );
        if (tagsStart === undefined) throw new Error('Tags が見つからない');
        expect(headerAt(bytes, tagsStart).end).toBeLessThan(bytes.length);
        expect(headerAt(out, tagsStart)).toEqual({ id: E.void, end: bytes.length });
    });

    it('Info の Title・DateUTC・SegmentFilename と CRC-32、SeekHead の Tags・Chapters を指す Seek を Void にする。Info を指す Seek は残す', () => {
        const bytes = sampleWebm();
        const { out } = scrubbed(bytes);
        const date = indexOf(bytes, 'my secret trip') + 'my secret trip'.length;
        // DateUTC（0x4461）・CRC-32（0xBF）の頭が Void（0xEC）になる
        expect(bytes[date]).toBe(0x44);
        expect(out[date]).toBe(0xec);
        const crc = Buffer.from(bytes).indexOf(Buffer.from([0xbf, 0x84, 1, 2, 3, 4]));
        expect(crc).toBeGreaterThan(date);
        expect(out[crc]).toBe(0xec);

        const infoSeekId = Buffer.from(uint(E.info));
        // Tags・Chapters の ID は SeekHead の中と要素の頭にあり、どちらも消える
        for (const removed of [E.tags, E.chapters]) {
            const id = Buffer.from(uint(removed));
            expect(Buffer.from(bytes).indexOf(id)).not.toBe(Buffer.from(bytes).lastIndexOf(id));
            expect(Buffer.from(out).includes(id)).toBe(false);
        }
        expect(Buffer.from(out).includes(infoSeekId)).toBe(true);
    });

    it('トラックの名前を消し、TrackEntry・Tracks の CRC-32 も Void にする', () => {
        const entry = el(
            E.trackEntry,
            el(E.crc32, [9, 9, 9, 9]),
            el(E.trackType, uint(1)),
            el(E.trackName, 'Front Camera of Alice'),
            el(E.video, el(E.pixelWidth, uint(8)), el(E.pixelHeight, uint(8))),
        );
        const bytes = concat(ebmlHeader(), el(E.segment, el(E.tracks, el(E.crc32, [7, 7, 7, 7]), entry)));
        const { out } = scrubbed(bytes);
        expect(contains(out, 'Alice')).toBe(false);
        expect(Buffer.from(out).includes(Buffer.from([0xbf, 0x84, 9, 9, 9, 9]))).toBe(false);
        expect(Buffer.from(out).includes(Buffer.from([0xbf, 0x84, 7, 7, 7, 7]))).toBe(false);
    });

    it.each([
        ['字幕', 0x11],
        ['メタデータ', 0x21],
        ['ロゴ', 0x10],
    ])('映像・音声でないトラック（%s）があれば断る（Block の中の位置情報は消せない）', (_label, type) => {
        expect(scanWebm(sampleWebm({ extraTracks: [otherTrack(type)] }))).toMatchObject({
            ok: false,
            code: 'unsupported',
        });
    });

    it('TrackType の無いトラックも断る', () => {
        const bytes = sampleWebm({ extraTracks: [el(E.trackEntry, el(E.trackNumber, uint(3)))] });
        expect(scanWebm(bytes)).toMatchObject({ ok: false, code: 'unsupported' });
    });

    it('幅・高さは 16384 まで（ちょうどは通す）。整数が 8 バイトを越えるものは読めないとする', () => {
        expect(scanWebm(sampleWebm({ video: { width: WEBM_LIMITS.edge, height: 2 } }))).toMatchObject({ ok: true });
        expect(scanWebm(sampleWebm({ video: { width: WEBM_LIMITS.edge + 1, height: 2 } }))).toMatchObject({
            ok: false,
            code: 'unsupported',
        });
        // 2^31 を越える幅（DB の integer に入らない）
        expect(scanWebm(sampleWebm({ video: { width: 2 ** 32, height: 2 } }))).toMatchObject({
            ok: false,
            code: 'unsupported',
        });
        const nineBytes = el(
            E.trackEntry,
            el(E.trackType, uint(1)),
            el(E.video, el(E.pixelWidth, [0, 0, 0, 0, 0, 0, 0, 0, 8]), el(E.pixelHeight, uint(8))),
        );
        expect(scanWebm(concat(ebmlHeader(), el(E.segment, el(E.tracks, nineBytes))))).toMatchObject({
            ok: false,
            code: 'undecodable',
        });
    });

    describe('細工したファイルで時間とメモリを使わせない', () => {
        it('Segment の直下は 10000 個まで（ちょうどは通し、越えたら読めないとする）', () => {
            expect(scanWebm(manyTags(WEBM_LIMITS.children - 1))).toMatchObject({ ok: true });
            expect(scanWebm(manyTags(WEBM_LIMITS.children))).toMatchObject({ ok: false, code: 'undecodable' });
        });

        it('空の Tags を 10 万個並べても（500 KB）、落ちずに読めないとする', () => {
            expect(() => scanWebm(manyTags(100_000))).not.toThrow();
            expect(scanWebm(manyTags(100_000))).toMatchObject({ ok: false, code: 'undecodable' });
        });

        it('隣り合う消す要素は 1 つの Void にまとめる（書き換えの数が要素の数で増えない）', () => {
            const few = scanWebm(manyTags(2));
            const many = scanWebm(manyTags(5000));
            if (!few.ok || !many.ok) throw new Error('読めなかった');
            expect(many.edits).toHaveLength(few.edits.length);
        });

        it('Info に空の Title を 9999 個ずつ入れた Info 99 個（約 3 MB）は、書き換えを作り切らずにすぐ読めないとする', () => {
            const info = el(E.info, interleaved(9_999, el(E.title), new Uint8Array()));
            const bytes = concat(ebmlHeader(), el(E.segment, namelessVideo, ...Array.from({ length: 99 }, () => info)));
            const started = performance.now();
            expect(scanWebm(bytes)).toMatchObject({ ok: false, code: 'undecodable' });
            expect(performance.now() - started).toBeLessThan(500);
        });

        const keptMuxer = el(E.muxingApp, 'm');
        it.each([
            ['Info の Title', (count: number) => el(E.info, interleaved(count, el(E.title, 't'), keptMuxer))],
            [
                'SeekHead の Tags を指す Seek',
                (count: number) =>
                    el(
                        E.seekHead,
                        interleaved(
                            count,
                            el(E.seek, el(E.seekId, uint(E.tags)), el(E.seekPosition, uint(1))),
                            el(E.seek, el(E.seekId, uint(E.info)), el(E.seekPosition, uint(1))),
                        ),
                    ),
            ],
            [
                'TrackEntry の Name',
                (count: number) =>
                    el(
                        E.tracks,
                        el(
                            E.trackEntry,
                            el(E.trackType, uint(2)),
                            interleaved(count, el(E.trackName, 'n'), el(E.trackNumber, uint(1))),
                        ),
                    ),
            ],
            ['前からある Void', (count: number) => interleaved(count, el(E.void, 'old'), keptMuxer)],
        ])(
            '消す要素（%s）を残す要素と交互に並べても、書き換えは 1000 まで（ちょうどは通し、越えたら読めないとする）',
            (_label, of) => {
                const file = (count: number) => concat(ebmlHeader(), el(E.segment, namelessVideo, of(count)));
                expect(scanWebm(file(WEBM_LIMITS.rewrites))).toMatchObject({ ok: true });
                expect(scanWebm(file(WEBM_LIMITS.rewrites + 1))).toMatchObject({ ok: false, code: 'undecodable' });
            },
        );

        it('中身の無い Void は書き換えに数えない', () => {
            const bytes = concat(
                ebmlHeader(),
                el(E.segment, namelessVideo, interleaved(5_000, el(E.void), new Uint8Array())),
            );
            expect(scanWebm(bytes)).toMatchObject({ ok: true, edits: [] });
        });

        it('大きさの分からない Cluster の中の要素も数え、合計が上限を越えたら読めないとする', () => {
            const blocks = (count: number) =>
                concat(
                    ebmlHeader(),
                    elUnknown(
                        E.segment,
                        tracks({ width: 4, height: 4 }),
                        // 中身の無い SimpleBlock（2 バイト）を並べる
                        elUnknown(
                            E.cluster,
                            new Uint8Array(count * 2).map((_, n) => (n % 2 === 0 ? 0xa3 : 0x80)),
                        ),
                    ),
                );
            expect(scanWebm(blocks(1000))).toMatchObject({ ok: true });
            const started = Date.now();
            expect(scanWebm(blocks(WEBM_LIMITS.elements))).toMatchObject({ ok: false, code: 'undecodable' });
            expect(Date.now() - started).toBeLessThan(3000);
        });
    });

    it('前からある Void の中身（書き出しの消し残し）を 0 で埋め、Void の頭と長さは変えない。中を変えた親の CRC-32 も Void にする', () => {
        const voids = ['old-top', 'old-segment', 'old-info', 'old-tracks', 'old-entry'];
        const bytes = concat(
            ebmlHeader(),
            el(E.void, 'old-top'),
            el(
                E.segment,
                el(E.void, 'old-segment'),
                el(E.info, el(E.crc32, [1, 2, 3, 4]), el(E.muxingApp, 'KeptMuxer'), el(E.void, 'old-info')),
                el(
                    E.tracks,
                    el(E.crc32, [5, 6, 7, 8]),
                    el(E.void, 'old-tracks'),
                    el(
                        E.trackEntry,
                        el(E.trackType, uint(1)),
                        el(E.void, 'old-entry'),
                        el(E.video, el(E.pixelWidth, uint(4)), el(E.pixelHeight, uint(4))),
                    ),
                ),
            ),
        );
        const { out } = scrubbed(bytes);
        expect(out.length).toBe(bytes.length);
        for (const old of voids) {
            const at = indexOf(bytes, old) - 2;
            expect(contains(out, old)).toBe(false);
            expect(headerAt(out, at)).toEqual({ id: E.void, end: at + 2 + old.length });
        }
        expect(contains(out, 'KeptMuxer')).toBe(true);
        expect(Buffer.from(out).includes(Buffer.from([0xbf, 0x84, 1, 2, 3, 4]))).toBe(false);
        expect(Buffer.from(out).includes(Buffer.from([0xbf, 0x84, 5, 6, 7, 8]))).toBe(false);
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
