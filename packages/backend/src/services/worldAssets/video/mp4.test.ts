import { describe, expect, it } from 'vitest';
import { applyEdits } from './byteEdits';
import { isIsoBmffVideo, scanMp4 } from './mp4';
import {
    box,
    concat,
    contains,
    ftyp,
    fullBox,
    indexOf,
    largeBox,
    mvhd,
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

function scrubbed(bytes: Uint8Array) {
    const scan = scanMp4(bytes);
    if (!scan.ok) throw new Error(`読めなかった: ${scan.message}`);
    return { ...scan, out: applyEdits(bytes, scan.edits) };
}

describe('scanMp4', () => {
    it('位置情報・機種・XMP・消し残し・GPS の track を同じ大きさの空き箱で消し、ほかの箱の位置と映像の標本はそのまま', () => {
        const { bytes, mdatData } = sampleMp4();
        for (const secret of [
            '+35.6895',
            'SecretPhone',
            'ISO6709',
            'secret-author',
            'old-secret',
            'GPS-1',
            'GPS-0002',
        ]) {
            expect(contains(bytes, secret)).toBe(true);
        }
        const { out, width, height } = scrubbed(bytes);
        expect({ width, height }).toEqual({ width: 1920, height: 1080 });
        expect(out.length).toBe(bytes.length);
        for (const secret of [
            '+35.6895',
            'SecretPhone',
            'ISO6709',
            'secret-author',
            'old-secret',
            'GPS-1',
            'GPS-0002',
        ]) {
            expect(contains(out, secret)).toBe(false);
        }
        // 映像の標本は同じ場所に残る（stco の指す先が変わらない）
        expect(indexOf(out, 'VIDEOFRAME')).toBe(mdatData);
        expect(indexOf(bytes, 'VIDEOFRAME')).toBe(mdatData);

        const before = boxesOf(bytes);
        const after = boxesOf(out);
        expect(after.map((b) => b.type)).toEqual(['ftyp', 'moov', 'free', 'free', 'mdat']);
        expect(after.map((b) => [b.start, b.end])).toEqual(before.map((b) => [b.start, b.end]));
        // XMP の uuid は 16 バイトの印ごと消える
        expect(Buffer.from(out).includes(Buffer.from(XMP_UUID))).toBe(false);

        const moov = childrenOf(out, find(after, 'moov'));
        expect(moov.map((b) => b.type)).toEqual(['mvhd', 'trak', 'free', 'free', 'free']);
        const videoTrak = childrenOf(out, find(moov, 'trak'));
        // 映像の track の中の udta も消える
        expect(videoTrak.map((b) => b.type)).toEqual(['tkhd', 'mdia', 'free']);
        // 消した箱の中身は全部 0
        for (const freed of [...moov.slice(2), videoTrak[2]]) {
            if (!freed) continue;
            expect(out.subarray(freed.start + 8, freed.end).every((b) => b === 0)).toBe(true);
        }
    });

    it('書き換えた結果をもう一度確かめても変わらない（消し残しが無い）', () => {
        const { out } = scrubbed(sampleMp4().bytes);
        const again = scrubbed(out);
        expect(Buffer.from(again.out).equals(Buffer.from(out))).toBe(true);
    });

    it('mvhd・tkhd・mdhd の作った日時・変えた日時を 0 にし、ほかの数は変えない', () => {
        const { bytes } = sampleMp4();
        const { out } = scrubbed(bytes);
        const moov = childrenOf(out, find(boxesOf(out), 'moov'));
        const mvhdBox = find(moov, 'mvhd');
        const tkhdBox = find(childrenOf(out, find(moov, 'trak')), 'tkhd');
        const mdhdBox = find(childrenOf(out, find(childrenOf(out, find(moov, 'trak')), 'mdia')), 'mdhd');
        for (const timed of [mvhdBox, tkhdBox, mdhdBox]) {
            expect([...out.subarray(timed.start + 12, timed.start + 20)]).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
            // その後ろ（timescale・track_ID）は残る
            expect(out.subarray(timed.start + 20, timed.start + 24).some((b) => b !== 0)).toBe(true);
        }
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

    it('GPS の track の標本を、co64 と、chunk ごとに数の違う stsc でも探して消す', () => {
        const { bytes, mdatData } = sampleMp4({ wideOffsets: true });
        const { out } = scrubbed(bytes);
        expect(contains(out, 'GPS-')).toBe(false);
        expect(indexOf(out, 'VIDEOFRAME')).toBe(mdatData);
        expect(out.subarray(mdatData + 10, mdatData + 23).every((b) => b === 0)).toBe(true);
    });

    it('大きさが固定の標本の数を細工して（約 43 億）も、配列を作らずにすぐ終わる', () => {
        const stbl = box(
            'stbl',
            fullBox('stsc', 0, u32(1), u32(1), u32(0xffffffff), u32(1)),
            fullBox('stsz', 0, u32(1), u32(0xffffffff)),
            fullBox('stco', 0, u32(1), u32(0)),
        );
        const gps = box(
            'trak',
            box('mdia', fullBox('hdlr', 0, u32(0), 'meta', new Array(12).fill(0)), box('minf', stbl)),
        );
        const bytes = concat(ftyp('isom', []), box('moov', trak({ handler: 'vide', width: 8, height: 8 }), gps));
        const started = Date.now();
        const { out } = scrubbed(bytes);
        expect(Date.now() - started).toBeLessThan(1000);
        // 全部の標本は 0 番目からファイルの終わりまで（範囲の外は捨てる）。ftyp も 0 になるが、細工したファイルなので構わない
        expect(out.length).toBe(bytes.length);
    });

    it('とても長い箱でも、引数の数で落ちない', () => {
        expect(() =>
            scanMp4(concat(ftyp('isom', []), box('moov', box('udta', new Uint8Array(1_000_000))))),
        ).not.toThrow();
    });

    it('標本の場所がファイルの外を指していても落ちない（範囲の中だけ消す）', () => {
        const bytes = concat(
            ftyp('isom', []),
            box(
                'moov',
                mvhd(),
                trak({ handler: 'vide', width: 8, height: 8 }),
                trak({ handler: 'tmcd', table: { chunks: [0xfffffff0], runs: [[1, 1]], sizes: [64] } }),
            ),
            box('mdat', 'frame'),
        );
        expect(scrubbed(bytes).out.length).toBe(bytes.length);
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
            '数が箱に収まらない stco',
            concat(
                ftyp('isom', []),
                box(
                    'moov',
                    trak({ handler: 'vide', width: 8, height: 8 }),
                    trak({ handler: 'meta', table: { chunks: [], runs: [], sizes: [] } }).map((b, n, all) =>
                        // stco の entry_count を 1000 にする（最後の箱の中の数）
                        n === all.length - 1 ? 0xe8 : n === all.length - 2 ? 0x03 : b,
                    ),
                ),
            ),
        ],
    ])('壊れた形（%s）は読めないと返す', (_label, bytes) => {
        expect(scanMp4(bytes)).toMatchObject({ ok: false, code: 'undecodable' });
    });

    it('境界ちょうど（子が親の終わりで終わる・ファイルの終わりで終わる）は通す', () => {
        const bytes = concat(ftyp('isom', []), box('moov', trak({ handler: 'vide', width: 2, height: 2 })));
        expect(scanMp4(bytes)).toMatchObject({ ok: true, width: 2, height: 2 });
    });

    it('断片にした MP4 に映像・音声でない track があれば断る。無ければ通す', () => {
        expect(scanMp4(sampleMp4({ fragmented: true }).bytes)).toMatchObject({ ok: false, code: 'unsupported' });
        const plain = concat(
            ftyp('iso6', ['iso6', 'dash']),
            box('moov', mvhd(), trak({ handler: 'vide', width: 4, height: 4 }), box('mvex')),
            box('moof', box('mfhd')),
            box('mdat', 'x'),
        );
        expect(scanMp4(plain)).toMatchObject({ ok: true });
    });

    it('映像・音声でない track に標本の表が無ければ（消す場所が分からない）断る', () => {
        const bytes = concat(
            ftyp('isom', []),
            box('moov', trak({ handler: 'vide', width: 8, height: 8 }), trak({ handler: 'meta' })),
        );
        expect(scanMp4(bytes)).toMatchObject({ ok: false, code: 'unsupported' });
    });

    it('映像の無いもの（音声だけ・幅が 0）は断る', () => {
        const audio = concat(ftyp('M4V ', []), box('moov', trak({ handler: 'soun' })));
        const zero = concat(ftyp('isom', []), box('moov', trak({ handler: 'vide', width: 0, height: 720 })));
        expect(scanMp4(audio)).toMatchObject({ ok: false, code: 'unsupported' });
        expect(scanMp4(zero)).toMatchObject({ ok: false, code: 'unsupported' });
    });

    it('圧縮した moov（cmov）は中を消せないので断る', () => {
        const bytes = concat(ftyp('isom', []), box('moov', box('cmov', box('dcom', 'zlib'))));
        expect(scanMp4(bytes)).toMatchObject({ ok: false, code: 'unsupported' });
    });

    it('印（brand）で決める: MOV は断り、機種の独自の印でも compatible に MP4 があれば通し、3GP は断る', () => {
        const moov = box('moov', trak({ handler: 'vide', width: 8, height: 8 }));
        expect(scanMp4(concat(ftyp('qt  ', ['qt  ']), moov))).toMatchObject({
            ok: false,
            code: 'unsupported',
            message: expect.stringContaining('MOV'),
        });
        expect(scanMp4(concat(ftyp('XAVC', ['XAVC', 'mp42', 'iso2']), moov))).toMatchObject({ ok: true });
        expect(scanMp4(concat(ftyp('3gp4', ['3gp4']), moov))).toMatchObject({ ok: false, code: 'unsupported' });
    });
});

describe('isIsoBmffVideo', () => {
    it('ftyp で始まり、HEIF・AVIF の印が無いもの', () => {
        expect(isIsoBmffVideo(sampleMp4().bytes)).toBe(true);
        expect(isIsoBmffVideo(concat(ftyp('heic', ['mif1', 'heic']), box('meta')))).toBe(false);
        expect(isIsoBmffVideo(concat(ftyp('mif1', ['avif', 'miaf']), box('meta')))).toBe(false);
        expect(isIsoBmffVideo(concat(ftyp('qt  ', ['qt  '])))).toBe(true);
        expect(isIsoBmffVideo(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]))).toBe(
            false,
        );
        // ftyp の大きさがファイルより大きい
        expect(isIsoBmffVideo(concat(u32(64), 'ftyp', 'isom', u32(0)))).toBe(false);
        expect(isIsoBmffVideo(new Uint8Array())).toBe(false);
    });

    it('fullBox は version を頭に置く（テストの組み立ての確認）', () => {
        expect([...fullBox('test', 1).subarray(8)]).toEqual([1, 0, 0, 0]);
    });
});
