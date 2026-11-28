/**
 * MP4（ISO BMFF）を読んで、置いてよい形にする書き換えを求める（変換はしない）。
 * - 再生に要る箱だけを残し、ほかの箱（udta・meta・XMP の uuid・知らない箱）は同じ大きさの free にして中身を 0 で埋める。
 *   位置情報（©xyz・com.apple.quicktime.location.ISO6709）・機種・撮った日時はここに入る。
 * - 映像・音声でない track（GoPro の GPS・タイムコード・字幕など）は trak ごと free にし、mdat の中のその標本も 0 で埋める。
 * - mvhd・tkhd・mdhd の作った日時・変えた日時を 0 にする。free・skip・wide の中身（編集ソフトの消し残し）も 0 にする。
 * 大きさはどこも変えないので、ほかの箱の位置（stco/co64 の指す先）はそのまま使える。
 */
import { ascii, type ByteEdit, readI32, readU32, readU64, written, zeroed } from './byteEdits';

export type VideoScan =
    | { ok: true; width: number; height: number; edits: ByteEdit[] }
    | { ok: false; code: 'unsupported' | 'undecodable'; message: string };

interface Box {
    type: string;
    start: number;
    /** 中身の始まり（頭の後ろ） */
    payload: number;
    end: number;
}

/** HEIF・AVIF など、同じ入れ物の画像（画像として作り直す） */
const IMAGE_BRANDS: ReadonlySet<string> = new Set([
    'mif1',
    'mif2',
    'msf1',
    'miaf',
    'heic',
    'heix',
    'heim',
    'heis',
    'hevc',
    'hevx',
    'avif',
    'avis',
    'MiHA',
    'MiHB',
    'MiHE',
    'jxl ',
]);
/** MP4 として受ける印（どれかが major か compatible にあれば MP4。機種の独自の major でも compatible に入る） */
const MP4_BRANDS: ReadonlySet<string> = new Set([
    'isom',
    'iso2',
    'iso3',
    'iso4',
    'iso5',
    'iso6',
    'iso7',
    'iso8',
    'iso9',
    'mp41',
    'mp42',
    'mp71',
    'avc1',
    'M4V ',
    'M4VH',
    'M4VP',
    'dash',
    'cmfc',
    'cmf2',
    'mmp4',
    'MSNV',
    'f4v ',
]);

const TOP_LEVEL_KEEP: ReadonlySet<string> = new Set([
    'ftyp',
    'styp',
    'moov',
    'mdat',
    'moof',
    'mfra',
    'sidx',
    'ssix',
    'pdin',
]);
/** 子のうち残すもの。ここに無い子は free にする */
const KEEP_IN: Readonly<Record<string, ReadonlySet<string>>> = {
    moov: new Set(['mvhd', 'trak', 'mvex', 'iods']),
    trak: new Set(['tkhd', 'tref', 'edts', 'mdia', 'trgr']),
    mdia: new Set(['mdhd', 'hdlr', 'minf', 'elng']),
    minf: new Set(['vmhd', 'smhd', 'hmhd', 'nmhd', 'sthd', 'gmhd', 'dinf', 'stbl']),
};
const PADDING: ReadonlySet<string> = new Set(['free', 'skip', 'wide']);
/** 作った日時・変えた日時を持つ箱 */
const TIMESTAMPED: ReadonlySet<string> = new Set(['mvhd', 'tkhd', 'mdhd']);
const PLAYED_HANDLERS: ReadonlySet<string> = new Set(['vide', 'soun']);

const fail = (code: 'unsupported' | 'undecodable', message: string): VideoScan => ({ ok: false, code, message });
const BROKEN = '動画として読めません（壊れているか、途中で切れています）';

class Malformed extends Error {}

/** [from, to) の中の箱を順に読む。大きさが合わなければ Malformed */
function readBoxes(bytes: Uint8Array, from: number, to: number): Box[] {
    const boxes: Box[] = [];
    const cursor = { at: from };
    while (cursor.at < to) {
        const at = cursor.at;
        if (to - at < 8) throw new Malformed();
        const size32 = readU32(bytes, at);
        const type = ascii(bytes, at + 4, 4);
        const large = size32 === 1;
        if (large && to - at < 16) throw new Malformed();
        const size = large ? readU64(bytes, at + 8) : size32 === 0 ? to - at : size32;
        const headerSize = (large ? 16 : 8) + (type === 'uuid' ? 16 : 0);
        if (size < headerSize || size > to - at) throw new Malformed();
        boxes.push({ type, start: at, payload: at + headerSize, end: at + size });
        cursor.at = at + size;
    }
    return boxes;
}

const children = (bytes: Uint8Array, box: Box): Box[] => readBoxes(bytes, box.payload, box.end);
const childOf = (bytes: Uint8Array, box: Box | undefined, type: string): Box | undefined =>
    box && children(bytes, box).find((child) => child.type === type);

/** 同じ大きさの free にして中身を 0 で埋める */
export function freeBoxEdits(box: { start: number; end: number }): ByteEdit[] {
    const size = box.end - box.start;
    const small = size <= 0xffffffff;
    const header = new Uint8Array(small ? 8 : 16);
    const view = new DataView(header.buffer);
    view.setUint32(0, small ? size : 1);
    header.set([0x66, 0x72, 0x65, 0x65], 4);
    if (!small) view.setBigUint64(8, BigInt(size));
    return [zeroed(box.start, size), written(box.start, header)];
}

/** ftyp の major と compatible（先頭が ftyp でなければ null） */
function brandsOf(bytes: Uint8Array): string[] | null {
    if (bytes.length < 16 || ascii(bytes, 4, 4) !== 'ftyp') return null;
    const size = readU32(bytes, 0);
    if (size < 16 || size > bytes.length) return null;
    const compatible = Array.from({ length: Math.floor((size - 16) / 4) }, (_, n) => ascii(bytes, 16 + n * 4, 4));
    return [ascii(bytes, 8, 4), ...compatible];
}

/** 先頭が ftyp の入れ物のうち、画像（HEIF・AVIF）でないもの。MP4 として受けるかは {@link scanMp4} が決める */
export function isIsoBmffVideo(bytes: Uint8Array): boolean {
    const brands = brandsOf(bytes);
    return brands !== null && !brands.some((brand) => IMAGE_BRANDS.has(brand));
}

/** 作った日時・変えた日時（version 0 は 4 バイトずつ、1 は 8 バイトずつ）を 0 にする */
function timestampEdits(bytes: Uint8Array, box: Box): ByteEdit[] {
    const length = bytes[box.payload] === 1 ? 16 : 8;
    if (box.end - box.payload < 4 + length) throw new Malformed();
    return [zeroed(box.payload + 4, length)];
}

interface Track {
    box: Box;
    handler: string;
    width: number;
    height: number;
    /** 標本のある範囲（mdat の中）。読めなければ null */
    samples: Array<{ at: number; length: number }> | null;
}

/** tkhd の幅・高さ（16.16 の固定小数）。行列が 90°・270° 回すなら入れ替える */
function trackSize(bytes: Uint8Array, tkhd: Box | undefined): { width: number; height: number } {
    if (!tkhd) return { width: 0, height: 0 };
    const v1 = bytes[tkhd.payload] === 1;
    const matrix = tkhd.payload + (v1 ? 52 : 40);
    const sizeAt = tkhd.payload + (v1 ? 88 : 76);
    if (sizeAt + 8 > tkhd.end) throw new Malformed();
    const width = Math.round(readU32(bytes, sizeAt) / 0x10000);
    const height = Math.round(readU32(bytes, sizeAt + 4) / 0x10000);
    const rotated = readI32(bytes, matrix) === 0 && readI32(bytes, matrix + 16) === 0;
    return rotated ? { width: height, height: width } : { width, height };
}

const fullBoxCount = (bytes: Uint8Array, box: Box, entryBytes: number): number => {
    if (box.end - box.payload < 8) throw new Malformed();
    const count = readU32(bytes, box.payload + 4);
    if (count * entryBytes > box.end - box.payload - 8) throw new Malformed();
    return count;
};

/** stco/co64・stsc・stsz から、標本の入っている範囲を求める。表が無い・知らない形なら null */
function sampleRanges(bytes: Uint8Array, stbl: Box | undefined): Track['samples'] {
    if (!stbl) return null;
    const tables = children(bytes, stbl);
    const find = (type: string) => tables.find((box) => box.type === type);
    const stco = find('stco');
    const co64 = find('co64');
    const stsc = find('stsc');
    const stsz = find('stsz');
    if (!(stco || co64) || !stsc || !stsz) return null;

    const offsets = stco
        ? Array.from({ length: fullBoxCount(bytes, stco, 4) }, (_, n) => readU32(bytes, stco.payload + 8 + n * 4))
        : co64
          ? Array.from({ length: fullBoxCount(bytes, co64, 8) }, (_, n) => readU64(bytes, co64.payload + 8 + n * 8))
          : [];
    const runs = Array.from({ length: fullBoxCount(bytes, stsc, 12) }, (_, n) => ({
        firstChunk: readU32(bytes, stsc.payload + 8 + n * 12),
        samplesPerChunk: readU32(bytes, stsc.payload + 12 + n * 12),
    }));
    if (stsz.end - stsz.payload < 12) throw new Malformed();
    const fixedSize = readU32(bytes, stsz.payload + 4);
    const sampleCount = readU32(bytes, stsz.payload + 8);
    if (fixedSize === 0 && sampleCount * 4 > stsz.end - stsz.payload - 12) throw new Malformed();

    // 大きさが固定なら数は表に縛られない（細工した数で配列を作らない）。表なら、どの標本も 1 回ずつしか読まない
    const state = { sample: 0, run: 0 };
    const sizesOf = (count: number): number => {
        if (fixedSize !== 0) return fixedSize * count;
        const sum = { total: 0, end: state.sample + count, at: state.sample };
        while (sum.at < sum.end) {
            sum.total += readU32(bytes, stsz.payload + 12 + sum.at * 4);
            sum.at += 1;
        }
        return sum.total;
    };
    return offsets.map((at, n) => {
        const chunk = n + 1;
        while (state.run + 1 < runs.length && (runs[state.run + 1]?.firstChunk ?? Number.POSITIVE_INFINITY) <= chunk) {
            state.run += 1;
        }
        const count = Math.min(runs[state.run]?.samplesPerChunk ?? 0, Math.max(0, sampleCount - state.sample));
        const length = sizesOf(count);
        state.sample += count;
        return { at, length };
    });
}

function readTrack(bytes: Uint8Array, box: Box): Track {
    const parts = children(bytes, box);
    const mdia = parts.find((child) => child.type === 'mdia');
    const hdlr = childOf(bytes, mdia, 'hdlr');
    if (hdlr && hdlr.end - hdlr.payload < 12) throw new Malformed();
    const handler = hdlr ? ascii(bytes, hdlr.payload + 8, 4) : '';
    const stbl = childOf(bytes, childOf(bytes, mdia, 'minf'), 'stbl');
    return {
        box,
        handler,
        ...trackSize(
            bytes,
            parts.find((child) => child.type === 'tkhd'),
        ),
        samples: PLAYED_HANDLERS.has(handler) ? [] : sampleRanges(bytes, stbl),
    };
}

/** 残す箱の中を見て、残さない子を free にする（stbl の中は標本の表だけなので見ない） */
function scrubChildren(bytes: Uint8Array, box: Box, tracks: ReadonlyMap<number, Track>): ByteEdit[] {
    const keep = KEEP_IN[box.type];
    if (!keep) return [];
    return children(bytes, box).flatMap((child): ByteEdit[] => {
        if (PADDING.has(child.type)) return [zeroed(child.payload, child.end - child.payload)];
        if (!keep.has(child.type)) return freeBoxEdits(child);
        const track = child.type === 'trak' ? tracks.get(child.start) : undefined;
        if (track && !PLAYED_HANDLERS.has(track.handler)) {
            return [...(track.samples ?? []).map((range) => zeroed(range.at, range.length)), ...freeBoxEdits(child)];
        }
        return [
            ...(TIMESTAMPED.has(child.type) ? timestampEdits(bytes, child) : []),
            ...scrubChildren(bytes, child, tracks),
        ];
    });
}

/** MP4 を確かめて、映像の大きさと、メタデータを消す書き換えを返す（先頭が ftyp であること）。 */
export function scanMp4(bytes: Uint8Array): VideoScan {
    const brands = brandsOf(bytes);
    if (!brands) return fail('undecodable', BROKEN);
    if (brands[0] === 'qt  ') {
        return fail('unsupported', 'MOV（QuickTime）は使えません。MP4 か WebM に書き出してから選んでください');
    }
    if (!brands.some((brand) => MP4_BRANDS.has(brand))) {
        return fail('unsupported', 'MP4・WebM の動画を選んでください');
    }
    try {
        const top = readBoxes(bytes, 0, bytes.length);
        const moovs = top.filter((box) => box.type === 'moov');
        if (moovs.length === 0) return fail('undecodable', BROKEN);
        const inMoov = moovs.flatMap((moov) => children(bytes, moov));
        if (inMoov.some((box) => box.type === 'cmov')) {
            return fail('unsupported', '圧縮した moov の MP4 は使えません。書き出し直してから選んでください');
        }
        const tracks = inMoov.filter((box) => box.type === 'trak').map((box) => readTrack(bytes, box));
        const hidden = tracks.filter((track) => !PLAYED_HANDLERS.has(track.handler));
        // 断片にした MP4 は標本の場所が moof にあり、映像・音声でない track の中身を確かに消せない
        const fragmented = inMoov.some((box) => box.type === 'mvex') || top.some((box) => box.type === 'moof');
        if (hidden.some((track) => track.samples === null || fragmented)) {
            return fail(
                'unsupported',
                '位置情報などの記録（映像・音声でないトラック）を消せない形の動画です。書き出し直してから選んでください',
            );
        }
        const video = tracks.find((track) => track.handler === 'vide' && track.width > 0 && track.height > 0);
        if (!video) return fail('unsupported', '映像の入った MP4・WebM の動画を選んでください');

        const byStart = new Map(tracks.map((track) => [track.box.start, track]));
        const edits = top.flatMap((box): ByteEdit[] => {
            if (box.type === 'moov') return [...scrubChildren(bytes, box, byStart)];
            if (PADDING.has(box.type)) return [zeroed(box.payload, box.end - box.payload)];
            return TOP_LEVEL_KEEP.has(box.type) ? [] : freeBoxEdits(box);
        });
        return { ok: true, width: video.width, height: video.height, edits };
    } catch (error) {
        if (error instanceof Malformed) return fail('undecodable', BROKEN);
        throw error;
    }
}
