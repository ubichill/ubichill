/**
 * MP4（ISO BMFF）を読んで、置いてよい形にする書き換えを求める（変換はしない）。
 * - 再生に要る箱だけを残し、ほかの箱（udta・meta・XMP の uuid・知らない箱）は同じ大きさの free にして中身を 0 で埋める。
 *   位置情報（©xyz・com.apple.quicktime.location.ISO6709）・機種・撮った日時はここに入る。
 * - 映像・音声でない track（GoPro の GPS・タイムコード・字幕など）は trak ごと free にする。
 * - mdat の中は、映像・音声の標本のある範囲だけを残して 0 で埋める（消した track の標本・meta の iloc が指していた Exif や
 *   サムネイル・書き出しの消し残し）。断片にした MP4 は標本の場所が moof にあり、moof と mdat をそのまま残すので、
 *   映像・音声でない track・どこかの meta の iloc・moof の中のメタデータの箱があれば断る。
 * - mvhd・tkhd・mdhd の作った日時・変えた日時、hdlr の名前と映像の標本の記述の compressorname（機種名が入る）を 0 にする。
 *   free・skip・wide の中身も 0 にする。
 * 大きさはどこも変えないので、ほかの箱の位置（stco/co64 の指す先）はそのまま使える。
 * 細工したファイルで時間とメモリを使わせないよう、箱・表の数に上限を掛ける（越えたら読めないとする）。
 * 映像の符号の中（H.264・HEVC の SEI など）は変換しないので消せない。
 */
import {
    ascii,
    type ByteEdit,
    createBudget,
    mergeZeros,
    readI32,
    readU32,
    readU64,
    TooComplex,
    written,
    zeroed,
} from './byteEdits';

export type VideoScan =
    | { ok: true; width: number; height: number; edits: ByteEdit[] }
    | { ok: false; code: 'unsupported' | 'undecodable'; message: string };

/** [start, end) の範囲 */
interface Span {
    start: number;
    end: number;
}

interface Box {
    type: string;
    start: number;
    /** 中身の始まり（頭の後ろ） */
    payload: number;
    end: number;
}

export const MP4_LIMITS = {
    /** ftyp の compatible の数 */
    brands: 64,
    /** 1 つの箱の直下の子の数（断片にした MP4 の moof・mdat の組もここで数える） */
    boxesPerLevel: 10_000,
    /** 1 回の検査で読む箱の数の合計 */
    boxes: 100_000,
    /** 映像・音声の track の chunk の数の合計 */
    chunks: 500_000,
    /** 映像・音声の標本のある範囲（隣り合うものはまとめた後）の数 */
    sampleRuns: 200_000,
    /** 断片にしていない MP4 のトップレベルの mdat の数（ふつうは 1 つ。断片にした MP4 は moof ごとにあり、0 で埋めないので数えない） */
    mdats: 64,
    /** 映像の幅・高さ */
    edge: 16_384,
} as const;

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

const TOP_LEVEL_KEEP: ReadonlySet<string> = new Set(['ftyp', 'styp', 'moov', 'moof', 'mfra', 'sidx', 'ssix', 'pdin']);
/** 子のうち残すもの。ここに無い子は free にする */
const KEEP_IN: Readonly<Record<string, ReadonlySet<string>>> = {
    moov: new Set(['mvhd', 'trak', 'mvex', 'iods']),
    trak: new Set(['tkhd', 'tref', 'edts', 'mdia', 'trgr']),
    mdia: new Set(['mdhd', 'hdlr', 'minf', 'elng']),
    minf: new Set(['vmhd', 'smhd', 'hmhd', 'nmhd', 'sthd', 'gmhd', 'dinf', 'stbl']),
};
const PADDING: ReadonlySet<string> = new Set(['free', 'skip', 'wide']);
/** 断片（moof・traf）の中にあれば断るメタデータの箱（断片はそのまま残すので消せない） */
const FRAGMENT_METADATA: ReadonlySet<string> = new Set(['udta', 'meta', 'meco']);
const XMP_UUID = Buffer.from('be7acfcb97a942e89c71999491e3afac', 'hex');
/** 作った日時・変えた日時を持つ箱 */
const TIMESTAMPED: ReadonlySet<string> = new Set(['mvhd', 'tkhd', 'mdhd']);
const PLAYED_HANDLERS: ReadonlySet<string> = new Set(['vide', 'soun']);

const fail = (code: 'unsupported' | 'undecodable', message: string): VideoScan => ({ ok: false, code, message });
const BROKEN = '動画として読めません（壊れているか、途中で切れています）';

class Malformed extends Error {}
class Refused extends Error {}

/** 同じ大きさの free にして中身を 0 で埋める */
export function freeBoxEdits(box: Span): ByteEdit[] {
    const size = box.end - box.start;
    const small = size <= 0xffffffff;
    const header = new Uint8Array(small ? 8 : 16);
    const view = new DataView(header.buffer);
    view.setUint32(0, small ? size : 1);
    header.set([0x66, 0x72, 0x65, 0x65], 4);
    if (!small) view.setBigUint64(8, BigInt(size));
    return [zeroed(box.start, size), written(box.start, header)];
}

/** 消す箱を、隣り合うものは 1 つの free にまとめて消す（細工した小さな箱を並べられても、書き換えを増やさない） */
function freeRuns(boxes: readonly Box[]): ByteEdit[] {
    const runs = boxes.reduce<Span[]>((merged, box) => {
        const last = merged.at(-1);
        if (last && last.end === box.start) last.end = box.end;
        else merged.push({ start: box.start, end: box.end });
        return merged;
    }, []);
    return runs.flatMap(freeBoxEdits);
}

/**
 * 先頭の ftyp の major と compatible。ftyp で始まらなければ null、compatible が多すぎれば 'too-many'
 * （1 回のアップロードで 1 回だけ読む。読むのは processVideo の sniffVideo）。
 */
export function ftypBrands(bytes: Uint8Array): readonly string[] | 'too-many' | null {
    if (bytes.length < 16 || ascii(bytes, 4, 4) !== 'ftyp') return null;
    const size = readU32(bytes, 0);
    if (size < 16 || size > bytes.length) return null;
    const count = Math.floor((size - 16) / 4);
    if (count > MP4_LIMITS.brands) return 'too-many';
    return [ascii(bytes, 8, 4), ...Array.from({ length: count }, (_, n) => ascii(bytes, 16 + n * 4, 4))];
}

/** HEIF・AVIF の画像の印があるか */
export const hasImageBrand = (brands: readonly string[]): boolean => brands.some((brand) => IMAGE_BRANDS.has(brand));

/** 1 回の検査で使う、数に上限のある箱の読み手 */
function boxReader(bytes: Uint8Array) {
    const spend = createBudget(MP4_LIMITS.boxes);
    /** [from, to) の中の箱を順に読む。大きさが合わなければ Malformed */
    const boxes = (from: number, to: number): Box[] => {
        const out: Box[] = [];
        const cursor = { at: from };
        while (cursor.at < to) {
            const at = cursor.at;
            if (to - at < 8) throw new Malformed();
            if (out.length >= MP4_LIMITS.boxesPerLevel) throw new TooComplex();
            spend();
            const size32 = readU32(bytes, at);
            const type = ascii(bytes, at + 4, 4);
            const large = size32 === 1;
            if (large && to - at < 16) throw new Malformed();
            const size = large ? readU64(bytes, at + 8) : size32 === 0 ? to - at : size32;
            const headerSize = (large ? 16 : 8) + (type === 'uuid' ? 16 : 0);
            if (size < headerSize || size > to - at) throw new Malformed();
            out.push({ type, start: at, payload: at + headerSize, end: at + size });
            cursor.at = at + size;
        }
        return out;
    };
    const children = (box: Box): Box[] => boxes(box.payload, box.end);
    const childOf = (box: Box | undefined, type: string): Box | undefined =>
        box && children(box).find((child) => child.type === type);
    return { boxes, children, childOf };
}
type BoxReader = ReturnType<typeof boxReader>;

/** 作った日時・変えた日時（version 0 は 4 バイトずつ、1 は 8 バイトずつ）を 0 にする */
function timestampEdits(bytes: Uint8Array, box: Box): ByteEdit[] {
    const length = bytes[box.payload] === 1 ? 16 : 8;
    if (box.end - box.payload < 4 + length) throw new Malformed();
    return [zeroed(box.payload + 4, length)];
}

/** hdlr の名前（version・flags・pre_defined・handler_type・reserved の後ろ。"GoPro AVC" のように機種が入る）を 0 にする */
const handlerNameEdits = (box: Box): ByteEdit[] =>
    box.end - box.payload > 24 ? [zeroed(box.payload + 24, box.end - box.payload - 24)] : [];

interface Track {
    box: Box;
    handler: string;
    width: number;
    height: number;
    stbl: Box | undefined;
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

function readTrack(bytes: Uint8Array, reader: BoxReader, box: Box): Track {
    const parts = reader.children(box);
    const mdia = parts.find((child) => child.type === 'mdia');
    const hdlr = reader.childOf(mdia, 'hdlr');
    if (hdlr && hdlr.end - hdlr.payload < 12) throw new Malformed();
    return {
        box,
        handler: hdlr ? ascii(bytes, hdlr.payload + 8, 4) : '',
        ...trackSize(
            bytes,
            parts.find((child) => child.type === 'tkhd'),
        ),
        stbl: reader.childOf(reader.childOf(mdia, 'minf'), 'stbl'),
    };
}

/** VisualSampleEntry の compressorname の場所（中身の始まりから）と、そこまでの決まった頭の長さ */
const COMPRESSOR_NAME = { at: 42, length: 32, header: 78 } as const;

/**
 * 映像の track の標本の記述（stsd の中の VisualSampleEntry）の compressorname（"GoPro AVC encoder" のように機種が入る）を 0 にする。
 * 決まった頭より短い記述には触らない。
 */
function compressorNameEdits(reader: BoxReader, track: Track): ByteEdit[] {
    const stsd = reader.childOf(track.stbl, 'stsd');
    if (!stsd) return [];
    // version・flags・entry_count の後ろに記述の箱が並ぶ
    if (stsd.end - stsd.payload < 8) throw new Malformed();
    return reader
        .boxes(stsd.payload + 8, stsd.end)
        .flatMap((entry) =>
            entry.end - entry.payload >= COMPRESSOR_NAME.header
                ? [zeroed(entry.payload + COMPRESSOR_NAME.at, COMPRESSOR_NAME.length)]
                : [],
        );
}

/** FullBox の entry_count（表が箱に収まらなければ Malformed） */
const entryCount = (bytes: Uint8Array, box: Box, entryBytes: number, headerBytes = 8): number => {
    if (box.end - box.payload < headerBytes) throw new Malformed();
    const count = readU32(bytes, box.payload + headerBytes - 4);
    if (count * entryBytes > box.end - box.payload - headerBytes) throw new Malformed();
    return count;
};

interface Chunks {
    starts: Float64Array;
    ends: Float64Array;
}

/**
 * 映像・音声の track の chunk（標本の入っている範囲）。stco/co64・stsc・stsz から求める。
 * chunk の数は全部の track で MP4_LIMITS.chunks まで。標本の大きさの表はどの行も 1 回しか読まない。
 */
function playedChunks(bytes: Uint8Array, reader: BoxReader, tracks: readonly Track[]): Chunks {
    const tables = tracks.map((track) => {
        if (!track.stbl) throw new Malformed();
        const parts = reader.children(track.stbl);
        const find = (type: string) => parts.find((box) => box.type === type);
        const stco = find('stco');
        const co64 = find('co64');
        const stsc = find('stsc');
        const stsz = find('stsz');
        const offsets = stco ?? co64;
        if (!offsets || !stsc || !stsz) throw new Malformed();
        const wide = !stco;
        return { offsets, wide, chunkCount: entryCount(bytes, offsets, wide ? 8 : 4), stsc, stsz };
    });
    const total = tables.reduce((sum, table) => sum + table.chunkCount, 0);
    if (total > MP4_LIMITS.chunks) throw new TooComplex();
    const chunks: Chunks = { starts: new Float64Array(total), ends: new Float64Array(total) };
    const filled = { n: 0 };
    for (const table of tables) {
        const runCount = entryCount(bytes, table.stsc, 12);
        if (runCount > MP4_LIMITS.chunks) throw new TooComplex();
        const runAt = (n: number) => table.stsc.payload + 8 + n * 12;
        if (table.stsz.end - table.stsz.payload < 12) throw new Malformed();
        const fixedSize = readU32(bytes, table.stsz.payload + 4);
        const sampleCount = readU32(bytes, table.stsz.payload + 8);
        if (fixedSize === 0) entryCount(bytes, table.stsz, 4, 12);
        // 大きさが固定なら数は表に縛られないので、数えずに掛ける
        const state = { sample: 0, run: 0 };
        const sizesOf = (count: number): number => {
            if (fixedSize !== 0) return fixedSize * count;
            const sum = { total: 0, at: state.sample, end: state.sample + count };
            while (sum.at < sum.end) {
                sum.total += readU32(bytes, table.stsz.payload + 12 + sum.at * 4);
                sum.at += 1;
            }
            return sum.total;
        };
        const chunk = { n: 0 };
        while (chunk.n < table.chunkCount) {
            // stsc の first_chunk は 1 から数える
            while (state.run + 1 < runCount && readU32(bytes, runAt(state.run + 1)) <= chunk.n + 1) state.run += 1;
            const perChunk = runCount > 0 ? readU32(bytes, runAt(state.run) + 4) : 0;
            const count = Math.min(perChunk, Math.max(0, sampleCount - state.sample));
            const start = table.wide
                ? readU64(bytes, table.offsets.payload + 8 + chunk.n * 8)
                : readU32(bytes, table.offsets.payload + 8 + chunk.n * 4);
            chunks.starts[filled.n] = start;
            chunks.ends[filled.n] = start + sizesOf(count);
            filled.n += 1;
            state.sample += count;
            chunk.n += 1;
        }
    }
    return chunks;
}

/** chunk を並べ、重なる・隣り合うものをまとめた範囲（始まりの順）。まとめた後の数にも上限 */
function mergedRuns(chunks: Chunks): Span[] {
    const order = Uint32Array.from({ length: chunks.starts.length }, (_, n) => n).sort(
        (a, b) => (chunks.starts[a] ?? 0) - (chunks.starts[b] ?? 0),
    );
    const runs: Span[] = [];
    for (const n of order) {
        const start = chunks.starts[n] ?? 0;
        const end = chunks.ends[n] ?? 0;
        if (end <= start) continue;
        const last = runs.at(-1);
        if (last && start <= last.end) last.end = Math.max(last.end, end);
        else {
            if (runs.length >= MP4_LIMITS.sampleRuns) throw new TooComplex();
            runs.push({ start, end });
        }
    }
    return runs;
}

/**
 * mdat の中身の範囲 spans（始まりの順・重ならない）のうち、標本の範囲 runs（始まりの順・重ならない）に入らないところを 0 で埋める。
 * どちらも前から 1 回ずつ進むので、時間は mdat と範囲の数の和に比例する（mdat ごとに runs を全部見ない）。
 */
export function zeroOutsideRuns(spans: readonly Span[], runs: readonly Span[]): ByteEdit[] {
    const edits: ByteEdit[] = [];
    const first = { n: 0 };
    for (const span of spans) {
        // この mdat より前で終わる範囲は、後ろの mdat にも掛からない
        while ((runs[first.n]?.end ?? Number.POSITIVE_INFINITY) <= span.start) first.n += 1;
        const walk = { n: first.n, at: span.start };
        while (walk.n < runs.length) {
            const run = runs[walk.n];
            if (!run || run.start >= span.end) break;
            if (run.start > walk.at) edits.push(zeroed(walk.at, run.start - walk.at));
            walk.at = Math.max(walk.at, run.end);
            walk.n += 1;
        }
        if (walk.at < span.end) edits.push(zeroed(walk.at, span.end - walk.at));
    }
    return edits;
}

/** 残す箱の中を見て、残さない子を free にする（stbl の中は標本の表だけなので見ない） */
function scrubChildren(bytes: Uint8Array, reader: BoxReader, box: Box, tracks: ReadonlyMap<number, Track>): ByteEdit[] {
    const keep = KEEP_IN[box.type];
    if (!keep) return [];
    const kids = reader.children(box);
    const removed = (child: Box) => {
        const track = child.type === 'trak' ? tracks.get(child.start) : undefined;
        return !keep.has(child.type) || (track !== undefined && !PLAYED_HANDLERS.has(track.handler));
    };
    return [
        ...freeRuns(kids.filter((child) => !PADDING.has(child.type) && removed(child))),
        ...kids.flatMap((child): ByteEdit[] => {
            if (PADDING.has(child.type)) return [zeroed(child.payload, child.end - child.payload)];
            if (removed(child)) return [];
            if (child.type === 'hdlr') return handlerNameEdits(child);
            return [
                ...(TIMESTAMPED.has(child.type) ? timestampEdits(bytes, child) : []),
                ...scrubChildren(bytes, reader, child, tracks),
            ];
        }),
    ];
}

const ILOC = Buffer.from('iloc');

/** meta の中の iloc（mdat などにある Exif・サムネイルの場所）があるか */
const hasItemLocations = (bytes: Uint8Array, metas: readonly Box[]): boolean =>
    metas.some((meta) =>
        Buffer.from(bytes.buffer, bytes.byteOffset + meta.payload, meta.end - meta.payload).includes(ILOC),
    );

/** トップレベル・moov・trak と、その直下の udta・meco の中の meta（深さを決めて読む） */
function metaBoxes(reader: BoxReader, top: readonly Box[], inMoov: readonly Box[], tracks: readonly Track[]): Box[] {
    const holders = [...top, ...inMoov, ...tracks.flatMap((track) => reader.children(track.box))];
    const nested = holders
        .filter((box) => box.type === 'udta' || box.type === 'meco')
        .flatMap((box) => reader.children(box));
    return [...holders, ...nested].filter((box) => box.type === 'meta');
}

const isXmp = (bytes: Uint8Array, box: Box): boolean =>
    box.type === 'uuid' && XMP_UUID.equals(bytes.subarray(box.payload - 16, box.payload));

/** 断片（moof とその中の traf）にメタデータの箱（udta・meta・meco・XMP の uuid）があるか */
function fragmentsHaveMetadata(bytes: Uint8Array, reader: BoxReader, top: readonly Box[]): boolean {
    const isMetadata = (box: Box) => FRAGMENT_METADATA.has(box.type) || isXmp(bytes, box);
    return top
        .filter((box) => box.type === 'moof')
        .some((moof) => {
            const parts = reader.children(moof);
            return (
                parts.some(isMetadata) ||
                parts.filter((part) => part.type === 'traf').some((traf) => reader.children(traf).some(isMetadata))
            );
        });
}

/**
 * MP4 を確かめて、映像の大きさと、メタデータを消す書き換えを返す。brands は {@link ftypBrands} が読んだもの
 * （'too-many' なら読めないとする）。
 */
export function scanMp4(bytes: Uint8Array, brands: readonly string[] | 'too-many'): VideoScan {
    if (brands === 'too-many') return fail('undecodable', BROKEN);
    if (brands[0] === 'qt  ') {
        return fail('unsupported', 'MOV（QuickTime）は使えません。MP4 か WebM に書き出してから選んでください');
    }
    if (!brands.some((brand) => MP4_BRANDS.has(brand))) {
        return fail('unsupported', 'MP4・WebM の動画を選んでください');
    }
    try {
        const reader = boxReader(bytes);
        const top = reader.boxes(0, bytes.length);
        const moovs = top.filter((box) => box.type === 'moov');
        if (moovs.length === 0) return fail('undecodable', BROKEN);
        const inMoov = moovs.flatMap((moov) => reader.children(moov));
        if (inMoov.some((box) => box.type === 'cmov')) {
            throw new Refused('圧縮した moov の MP4 は使えません。書き出し直してから選んでください');
        }
        const tracks = inMoov.filter((box) => box.type === 'trak').map((box) => readTrack(bytes, reader, box));
        const played = tracks.filter((track) => PLAYED_HANDLERS.has(track.handler));
        // 断片にした MP4 は標本の場所が moof にあり、mdat の中の映像・音声でないものを確かに消せない
        const fragmented = inMoov.some((box) => box.type === 'mvex') || top.some((box) => box.type === 'moof');
        const mdats = top.filter((box) => box.type === 'mdat');
        if (!fragmented && mdats.length > MP4_LIMITS.mdats) throw new TooComplex();
        if (
            fragmented &&
            (played.length < tracks.length ||
                hasItemLocations(bytes, metaBoxes(reader, top, inMoov, tracks)) ||
                fragmentsHaveMetadata(bytes, reader, top))
        ) {
            throw new Refused(
                '位置情報などの記録（映像・音声でないトラック・埋め込みの画像・断片の中の記録）を消せない形の動画です。書き出し直してから選んでください',
            );
        }
        const video = played.find((track) => track.handler === 'vide' && track.width > 0 && track.height > 0);
        if (!video) throw new Refused('映像の入った MP4・WebM の動画を選んでください');
        if (video.width > MP4_LIMITS.edge || video.height > MP4_LIMITS.edge) {
            throw new Refused(`動画の幅・高さは ${MP4_LIMITS.edge} までです`);
        }

        const runs = fragmented ? null : mergedRuns(playedChunks(bytes, reader, played));
        const byStart = new Map(tracks.map((track) => [track.box.start, track]));
        const removed = (box: Box) => box.type !== 'mdat' && !PADDING.has(box.type) && !TOP_LEVEL_KEEP.has(box.type);
        const edits = [
            ...freeRuns(top.filter(removed)),
            ...top.flatMap((box): ByteEdit[] => {
                if (box.type === 'moov') return scrubChildren(bytes, reader, box, byStart);
                if (PADDING.has(box.type)) return [zeroed(box.payload, box.end - box.payload)];
                return [];
            }),
            ...(runs
                ? zeroOutsideRuns(
                      mdats.map((mdat) => ({ start: mdat.payload, end: mdat.end })),
                      runs,
                  )
                : []),
            ...played
                .filter((track) => track.handler === 'vide')
                .flatMap((track) => compressorNameEdits(reader, track)),
        ];
        return { ok: true, width: video.width, height: video.height, edits: mergeZeros(edits) };
    } catch (error) {
        if (error instanceof Refused) return fail('unsupported', error.message);
        if (error instanceof Malformed || error instanceof TooComplex) return fail('undecodable', BROKEN);
        throw error;
    }
}
