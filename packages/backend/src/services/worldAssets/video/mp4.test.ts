import { describe, expect, it } from 'vitest';
import { applyEdits } from './byteEdits';
import { ftypBrands, hasImageBrand, MP4_LIMITS, scanMp4 } from './mp4';
import {
    box,
    concat,
    contains,
    ftyp,
    fullBox,
    indexOf,
    largeBox,
    mvhd,
    SAMPLE_MDAT,
    sampleMp4,
    trak,
    u32,
    XMP_UUID,
} from './videoFixtures';

/** [from, to) の箱の種類と場所（テストで書き換えた後の形を見る） */
function boxesOf(bytes: Uint8Array, from = 0, to = bytes.length): Array<{ type: string; start: number; end: number }> {
    if (from >= to) return [];
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const size = view.getUint32(from);
    const end = from + (size === 1 ? Number(view.getBigUint64(from + 8)) : size === 0 ? to - from : size);
    const type = String.fromCharCode(...bytes.subarray(from + 4, from + 8));
    return [{ type, start: from, end }, ...boxesOf(bytes, end, to)];
}
const childrenOf = (bytes: Uint8Array, parent: { start: number; end: number }) =>
    boxesOf(bytes, parent.start + 8, parent.end);
const find = (list: ReturnType<typeof boxesOf>, type: string) => {
    const found = list.find((b) => b.type === type);
    if (!found) throw new Error(`${type} が無い`);
    return found;
};

/** 先頭の ftyp を読んでから確かめる（アップロードと同じ順） */
const scan = (bytes: Uint8Array) => {
    const brands = ftypBrands(bytes);
    if (brands === null) throw new Error('ftyp が無い');
    return scanMp4(bytes, brands);
};

function scrubbed(bytes: Uint8Array) {
    const result = scan(bytes);
    if (!result.ok) throw new Error(`読めなかった: ${result.message}`);
    return { ...result, out: applyEdits(bytes, result.edits) };
}

const SECRETS = ['+35.6895', 'SecretPhone', 'ISO6709', 'secret-author', 'old-secret', 'SecretCam'];
const HIDDEN_IN_MDAT = [SAMPLE_MDAT.gps1, SAMPLE_MDAT.gps2, SAMPLE_MDAT.exif];
const PLAYED_IN_MDAT = [SAMPLE_MDAT.video1, SAMPLE_MDAT.audio, SAMPLE_MDAT.video2];

/** 大きさの知らない箱を count 個並べたもの（ftyp・moov の後ろ） */
const manyBoxes = (count: number) =>
    concat(
        ftyp('isom', []),
        box('moov', trak({ handler: 'vide', width: 8, height: 8 })),
        ...Array.from({ length: count }, () => box('junk')),
    );

describe('scanMp4', () => {
    it('位置情報・機種・XMP・消し残し・GPS の track を同じ大きさの空き箱で消し、ほかの箱の位置と映像・音声の標本はそのまま', () => {
        const { bytes, mdatData } = sampleMp4();
        for (const secret of SECRETS) expect(contains(bytes, secret)).toBe(true);
        const { out, width, height } = scrubbed(bytes);
        expect({ width, height }).toEqual({ width: 1920, height: 1080 });
        expect(out.length).toBe(bytes.length);
        for (const secret of SECRETS) expect(contains(out, secret)).toBe(false);
        // 映像・音声の標本は同じ場所に残る（stco の指す先が変わらない）
        for (const part of PLAYED_IN_MDAT) expect(indexOf(out, part.text)).toBe(mdatData + part.at);

        const before = boxesOf(bytes);
        const after = boxesOf(out);
        expect(after.map((b) => b.type)).toEqual(['ftyp', 'moov', 'free', 'free', 'mdat']);
        expect(after.map((b) => [b.start, b.end])).toEqual(before.map((b) => [b.start, b.end]));
        // XMP の uuid は 16 バイトの印ごと消える
        expect(Buffer.from(out).includes(Buffer.from(XMP_UUID))).toBe(false);

        const moov = childrenOf(out, find(after, 'moov'));
        // GPS の trak・udta・meta は隣り合うので 1 つの free にまとまる（moov の終わりは変わらない）
        expect(moov.map((b) => b.type)).toEqual(['mvhd', 'trak', 'trak', 'free']);
        expect(moov.at(-1)?.end).toBe(find(after, 'moov').end);
        const videoTrak = childrenOf(out, find(moov, 'trak'));
        // 映像の track の中の udta も消える
        expect(videoTrak.map((b) => b.type)).toEqual(['tkhd', 'mdia', 'free']);
        // 消した箱の中身は全部 0
        for (const freed of [...moov.slice(3), videoTrak[2]]) {
            if (!freed) continue;
            expect(out.subarray(freed.start + 8, freed.end).every((b) => b === 0)).toBe(true);
        }
    });

    it('mdat の中は映像・音声の標本だけを残し、消した track の標本・どこからも指されない埋め込みの画像を 0 で埋める', () => {
        const { bytes, mdatData } = sampleMp4();
        const { out } = scrubbed(bytes);
        for (const part of HIDDEN_IN_MDAT) {
            expect(contains(bytes, part.text)).toBe(true);
            expect(out.subarray(mdatData + part.at, mdatData + part.at + part.text.length).every((b) => b === 0)).toBe(
                true,
            );
        }
        for (const part of PLAYED_IN_MDAT) expect(indexOf(out, part.text)).toBe(mdatData + part.at);
    });

    it('co64（64 ビットの場所）の映像の track でも、標本の外を 0 で埋める', () => {
        const { bytes, mdatData } = sampleMp4({ wideOffsets: true });
        const { out } = scrubbed(bytes);
        expect(contains(out, 'GPS-')).toBe(false);
        expect(contains(out, 'EXIF-THUMB')).toBe(false);
        for (const part of PLAYED_IN_MDAT) expect(indexOf(out, part.text)).toBe(mdatData + part.at);
    });

    it('書き換えた結果をもう一度確かめても変わらない（消し残しが無い）', () => {
        const { out } = scrubbed(sampleMp4().bytes);
        const again = scrubbed(out);
        expect(Buffer.from(again.out).equals(Buffer.from(out))).toBe(true);
    });

    it('mvhd・tkhd・mdhd の作った日時・変えた日時と hdlr の名前を 0 にし、ほかの数は変えない', () => {
        const { bytes } = sampleMp4();
        const { out } = scrubbed(bytes);
        const moov = childrenOf(out, find(boxesOf(out), 'moov'));
        const mvhdBox = find(moov, 'mvhd');
        const mdia = childrenOf(out, find(childrenOf(out, find(moov, 'trak')), 'mdia'));
        const tkhdBox = find(childrenOf(out, find(moov, 'trak')), 'tkhd');
        for (const timed of [mvhdBox, tkhdBox, find(mdia, 'mdhd')]) {
            expect([...out.subarray(timed.start + 12, timed.start + 20)]).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
            // その後ろ（timescale・track_ID）は残る
            expect(out.subarray(timed.start + 20, timed.start + 24).some((b) => b !== 0)).toBe(true);
        }
        const hdlrBox = find(mdia, 'hdlr');
        // handler_type（vide）は残し、名前だけを消す
        expect(String.fromCharCode(...out.subarray(hdlrBox.start + 16, hdlrBox.start + 20))).toBe('vide');
        expect(out.subarray(hdlrBox.start + 32, hdlrBox.end).every((b) => b === 0)).toBe(true);
    });

    it('version 1 の tkhd（64 ビットの日時）の幅・高さを読み、90° 回す行列なら縦横を入れ替える', () => {
        const bytes = concat(
            ftyp('mp42', ['mp42', 'isom']),
            box('moov', mvhd(), trak({ handler: 'vide', width: 1920, height: 1080, tkhdVersion: 1, rotate: true })),
            box('mdat'),
        );
        const { out, width, height } = scrubbed(bytes);
        expect({ width, height }).toEqual({ width: 1080, height: 1920 });
        const tkhdBox = find(childrenOf(out, find(childrenOf(out, find(boxesOf(out), 'moov')), 'trak')), 'tkhd');
        expect(out.subarray(tkhdBox.start + 12, tkhdBox.start + 28).every((b) => b === 0)).toBe(true);
    });

    it('幅・高さが 16384 を越える映像は断る（ちょうどは通す）', () => {
        const of = (width: number) =>
            concat(ftyp('isom', []), box('moov', trak({ handler: 'vide', width, height: 2 })));
        expect(scan(of(MP4_LIMITS.edge))).toMatchObject({ ok: true });
        expect(scan(of(MP4_LIMITS.edge + 1))).toMatchObject({ ok: false, code: 'unsupported' });
    });

    it('64 ビットの大きさの箱も同じ大きさの free にする（後ろの箱の位置が変わらない）', () => {
        const udta = largeBox('udta', box('©xyz', '+35.0+139.0/'));
        const bytes = concat(
            ftyp('isom', []),
            box('moov', mvhd(), udta, trak({ handler: 'vide', width: 320, height: 240 })),
            box('mdat', 'frame'),
        );
        const { out } = scrubbed(bytes);
        const moov = childrenOf(out, find(boxesOf(out), 'moov'));
        expect(moov.map((b) => b.type)).toEqual(['mvhd', 'free', 'trak']);
        expect(moov[1]?.end ?? 0).toBe((moov[1]?.start ?? 0) + udta.length);
        expect(contains(out, '+35.0')).toBe(false);
    });

    it('最後の箱の大きさ 0（ファイルの終わりまで）を読める', () => {
        const bytes = concat(
            ftyp('isom', []),
            box('moov', mvhd(), trak({ handler: 'vide', width: 8, height: 8 })),
            u32(0),
            'mdat',
            'until-the-end',
        );
        expect(scrubbed(bytes).out.length).toBe(bytes.length);
    });

    it('映像・音声でない track の標本の表が無くても（mdat の外側を 0 にするので）通す', () => {
        const bytes = concat(
            ftyp('isom', []),
            box('moov', trak({ handler: 'vide', width: 8, height: 8 }), trak({ handler: 'meta', table: null })),
            box('mdat', 'GPS-SECRET'),
        );
        expect(contains(scrubbed(bytes).out, 'GPS-SECRET')).toBe(false);
    });

    it('標本の場所がファイルの外を指していても落ちない（範囲の中だけ残す）', () => {
        const bytes = concat(
            ftyp('isom', []),
            box(
                'moov',
                mvhd(),
                trak({
                    handler: 'vide',
                    width: 8,
                    height: 8,
                    table: { chunks: [0xfffffff0], runs: [[1, 1]], sizes: [64] },
                }),
            ),
            box('mdat', 'frame'),
        );
        expect(scrubbed(bytes).out.length).toBe(bytes.length);
    });

    describe('細工したファイルで時間とメモリを使わせない', () => {
        it('1 つの階層の箱は 10000 個まで（ちょうどは通し、越えたら読めないとする）', () => {
            // ftyp・moov の 2 個を足して、ちょうど上限
            expect(scan(manyBoxes(MP4_LIMITS.boxesPerLevel - 2))).toMatchObject({ ok: true });
            expect(scan(manyBoxes(MP4_LIMITS.boxesPerLevel - 1))).toMatchObject({ ok: false, code: 'undecodable' });
        });

        it('隣り合う知らない箱は 1 つの free にまとめる（書き換えの数が箱の数で増えない）', () => {
            const few = scan(manyBoxes(2));
            const many = scan(manyBoxes(1000));
            if (!few.ok || !many.ok) throw new Error('読めなかった');
            expect(many.edits).toHaveLength(few.edits.length);
            const out = applyEdits(manyBoxes(1000), many.edits);
            expect(boxesOf(out).map((b) => b.type)).toEqual(['ftyp', 'moov', 'free']);
        });

        it('compatible の印は 64 個まで（越えたら読めないとし、印を並べ切らない）', () => {
            const brands = (count: number) =>
                concat(
                    ftyp(
                        'isom',
                        Array.from({ length: count }, () => 'isom'),
                    ),
                    box('moov', trak({ handler: 'vide', width: 2, height: 2 })),
                );
            expect(ftypBrands(brands(MP4_LIMITS.brands))).toHaveLength(MP4_LIMITS.brands + 1);
            expect(scan(brands(MP4_LIMITS.brands))).toMatchObject({ ok: true });
            expect(ftypBrands(brands(MP4_LIMITS.brands + 1))).toBe('too-many');
            expect(scanMp4(brands(MP4_LIMITS.brands + 1), 'too-many')).toMatchObject({
                ok: false,
                code: 'undecodable',
            });
        });

        it('映像の track の chunk が上限を越えたら、場所の表を読む前に断る', () => {
            const count = MP4_LIMITS.chunks + 1;
            // entry_count だけを大きくし、表の中身は箱に収まる分だけ置く（数が箱に収まらないので、どちらにしても読まない）
            const stbl = box(
                'stbl',
                fullBox('stsc', 0, u32(0)),
                fullBox('stsz', 0, u32(1), u32(0)),
                fullBox('stco', 0, u32(count), new Uint8Array(count * 4)),
            );
            const video = box(
                'trak',
                box('tkhd', [0, 0, 0, 0], new Array(72).fill(0), u32(8 * 0x10000), u32(8 * 0x10000)),
                box('mdia', fullBox('hdlr', 0, u32(0), 'vide', new Array(12).fill(0)), box('minf', stbl)),
            );
            const started = Date.now();
            expect(scan(concat(ftyp('isom', []), box('moov', video)))).toMatchObject({
                ok: false,
                code: 'undecodable',
            });
            expect(Date.now() - started).toBeLessThan(1000);
        });

        it('大きさが固定の標本の数を細工して（約 43 億）も、配列を作らずにすぐ終わる', () => {
            const stbl = box(
                'stbl',
                fullBox('stsc', 0, u32(1), u32(1), u32(0xffffffff), u32(1)),
                fullBox('stsz', 0, u32(1), u32(0xffffffff)),
                fullBox('stco', 0, u32(1), u32(0)),
            );
            const video = box(
                'trak',
                box('tkhd', [0, 0, 0, 0], new Array(72).fill(0), u32(8 * 0x10000), u32(8 * 0x10000)),
                box('mdia', fullBox('hdlr', 0, u32(0), 'vide', new Array(12).fill(0)), box('minf', stbl)),
            );
            const started = Date.now();
            const { out } = scrubbed(concat(ftyp('isom', []), box('moov', video), box('mdat', 'x')));
            expect(Date.now() - started).toBeLessThan(1000);
            expect(contains(out, 'mdat')).toBe(true);
        });

        it('とても長い箱でも、引数の数で落ちない', () => {
            expect(() =>
                scan(concat(ftyp('isom', []), box('moov', box('udta', new Uint8Array(1_000_000))))),
            ).not.toThrow();
        });
    });

    it.each([
        ['大きさが 8 未満の箱', concat(ftyp('isom', []), u32(7), 'moov')],
        // moov はファイルの終わりちょうどで終わり、中の trak だけが moov を越える
        ['親の終わりを越える子', concat(ftyp('isom', []), u32(24), 'moov', u32(20), 'trak', new Array(8).fill(0))],
        ['64 ビットの大きさが 16 未満', concat(ftyp('isom', []), u32(1), 'moov', [0, 0, 0, 0, 0, 0, 0, 15])],
        ['頭の途中で切れた最後の箱', concat(ftyp('isom', []), box('moov', mvhd()), [0, 0, 0])],
        [
            'uuid の印が収まらない',
            concat(ftyp('isom', []), box('moov', mvhd()), u32(20), 'uuid', new Array(12).fill(0)),
        ],
        [
            '途中で切れた mdat',
            concat(
                ftyp('isom', []),
                box('moov', mvhd(), trak({ handler: 'vide', width: 8, height: 8 })),
                u32(1000),
                'mdat',
            ),
        ],
        ['moov が無い', concat(ftyp('isom', []), box('mdat', 'x'))],
        [
            '映像の track に標本の表が無い（標本の外を 0 にできない）',
            concat(ftyp('isom', []), box('moov', trak({ handler: 'vide', width: 8, height: 8, table: null }))),
        ],
        [
            '数が箱に収まらない stco',
            concat(
                ftyp('isom', []),
                box(
                    'moov',
                    trak({ handler: 'vide', width: 8, height: 8 }).map((b, n, all) =>
                        // stco の entry_count を 1000 にする（最後の箱の中の数）
                        n === all.length - 1 ? 0xe8 : n === all.length - 2 ? 0x03 : b,
                    ),
                ),
            ),
        ],
    ])('壊れた形（%s）は読めないと返す', (_label, bytes) => {
        expect(scan(bytes)).toMatchObject({ ok: false, code: 'undecodable' });
    });

    it('境界ちょうど（子が親の終わりで終わる・ファイルの終わりで終わる）は通す', () => {
        const bytes = concat(ftyp('isom', []), box('moov', trak({ handler: 'vide', width: 2, height: 2 })));
        expect(scan(bytes)).toMatchObject({ ok: true, width: 2, height: 2 });
    });

    it('断片にした MP4 は、映像・音声でない track か、meta の iloc（埋め込みの画像の場所）があれば断る。無ければ通す', () => {
        expect(scan(sampleMp4({ fragmented: true }).bytes)).toMatchObject({ ok: false, code: 'unsupported' });
        const fragmented = (...extra: Uint8Array[]) =>
            concat(
                ftyp('iso6', ['iso6', 'dash']),
                box('moov', mvhd(), trak({ handler: 'vide', width: 4, height: 4 }), box('mvex'), ...extra),
                box('moof', box('mfhd')),
                box('mdat', 'x'),
            );
        expect(scan(fragmented())).toMatchObject({ ok: true });
        expect(scan(fragmented(box('udta', box('meta', box('iloc', 'exif-at')))))).toMatchObject({
            ok: false,
            code: 'unsupported',
        });
        // ffmpeg の書くタイトルなど（ilst の中の値）は meta の中にあるので、free にすれば消える
        expect(scan(fragmented(box('udta', box('meta', box('ilst', 'title')))))).toMatchObject({ ok: true });
    });

    it('映像の無いもの（音声だけ・幅が 0）は断る', () => {
        const audio = concat(ftyp('M4V ', []), box('moov', trak({ handler: 'soun' })));
        const zero = concat(ftyp('isom', []), box('moov', trak({ handler: 'vide', width: 0, height: 720 })));
        expect(scan(audio)).toMatchObject({ ok: false, code: 'unsupported' });
        expect(scan(zero)).toMatchObject({ ok: false, code: 'unsupported' });
    });

    it('圧縮した moov（cmov）は中を消せないので断る', () => {
        const bytes = concat(ftyp('isom', []), box('moov', box('cmov', box('dcom', 'zlib'))));
        expect(scan(bytes)).toMatchObject({ ok: false, code: 'unsupported' });
    });

    it('印（brand）で決める: MOV は断り、機種の独自の印でも compatible に MP4 があれば通し、3GP は断る', () => {
        const moov = box('moov', trak({ handler: 'vide', width: 8, height: 8 }));
        expect(scan(concat(ftyp('qt  ', ['qt  ']), moov))).toMatchObject({
            ok: false,
            code: 'unsupported',
            message: expect.stringContaining('MOV'),
        });
        expect(scan(concat(ftyp('XAVC', ['XAVC', 'mp42', 'iso2']), moov))).toMatchObject({ ok: true });
        expect(scan(concat(ftyp('3gp4', ['3gp4']), moov))).toMatchObject({ ok: false, code: 'unsupported' });
    });
});

describe('ftypBrands・hasImageBrand', () => {
    it('ftyp で始まるものの印を読み、HEIF・AVIF の印を見分ける', () => {
        expect(ftypBrands(sampleMp4().bytes)).toEqual(['isom', 'isom', 'iso2', 'avc1', 'mp41']);
        expect(hasImageBrand(['heic', 'mif1', 'heic'])).toBe(true);
        expect(hasImageBrand(['mif1', 'avif', 'miaf'])).toBe(true);
        expect(hasImageBrand(['qt  ', 'qt  '])).toBe(false);
        expect(ftypBrands(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]))).toBeNull();
        // ftyp の大きさがファイルより大きい
        expect(ftypBrands(concat(u32(64), 'ftyp', 'isom', u32(0)))).toBeNull();
        expect(ftypBrands(new Uint8Array())).toBeNull();
    });

    it('fullBox は version を頭に置く（テストの組み立ての確認）', () => {
        expect([...fullBox('test', 1).subarray(8)]).toEqual([1, 0, 0, 0]);
    });
});
