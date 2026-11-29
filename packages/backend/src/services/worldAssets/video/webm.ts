/**
 * WebM（EBML）を読んで、置いてよい形にする書き換えを求める（変換はしない）。
 * - Tags（撮った場所・機種などの自由な記録）・Attachments（WebM には無いが、Matroska の書き出しで付くことがある）・Chapters を、
 *   同じ長さの Void にする。SeekHead のそれらを指す Seek も Void にする。
 * - Info の Title・DateUTC・SegmentFilename・PrevFilename・NextFilename と、TrackEntry の Name を Void にする。
 * - 読む階層（EBML の外・Segment・SeekHead・Info・Tracks・TrackEntry）に前からある Void の中身（書き出しの消し残し）を 0 で埋める。
 * - 書き換えた要素の親（と、その親）に CRC-32 があれば、それも Void にする（合わなくなるため）。
 * - 映像・音声でないトラック（字幕・メタデータ。GPS を字幕にしたドライブレコーダーなど）があれば断る（Block の中は消せない）。
 * 長さはどこも変えないので、Cues・SeekHead の位置はそのまま使える。
 * 細工したファイルで時間とメモリを使わせないよう、要素の数と書き換えの数に上限を掛ける（越えたら読めないとする）。
 */
import { ascii, type ByteEdit, createBudget, mergeZeros, TooComplex, written, zeroed } from './byteEdits';
import type { VideoScan } from './mp4';

const ID = {
    ebml: 0x1a45dfa3,
    docType: 0x4282,
    segment: 0x18538067,
    seekHead: 0x114d9b74,
    seek: 0x4dbb,
    seekId: 0x53ab,
    info: 0x1549a966,
    title: 0x7ba9,
    dateUtc: 0x4461,
    segmentFilename: 0x7384,
    prevFilename: 0x3c83ab,
    nextFilename: 0x3e83bb,
    tracks: 0x1654ae6b,
    trackEntry: 0xae,
    trackType: 0x83,
    trackName: 0x536e,
    video: 0xe0,
    pixelWidth: 0xb0,
    pixelHeight: 0xba,
    cluster: 0x1f43b675,
    cues: 0x1c53bb6b,
    tags: 0x1254c367,
    attachments: 0x1941a469,
    chapters: 0x1043a770,
    void: 0xec,
    crc32: 0xbf,
} as const;

export const WEBM_LIMITS = {
    /** 1 つの要素の直下の子の数（Segment の直下の Cluster も数える） */
    children: 10_000,
    /** 1 回の検査で読む要素の数の合計（大きさの分からない Cluster の中の Block も数える） */
    elements: 1_000_000,
    /**
     * 1 回の検査で Void にする・中身を 0 で埋める要素（隣り合う消す要素はまとめた後）の数の合計。ふつうの WebM は 10 もない。
     * 消す要素と残す要素を交互に並べるとまとめられないので、数で止める
     */
    rewrites: 1_000,
    /** 整数の要素の長さ（EBML の決まりで 8 バイトまで） */
    uintBytes: 8,
    /** 映像の幅・高さ */
    edge: 16_384,
} as const;

/** Segment の直下に来る要素（大きさの分からない Cluster は、これが出てきたところで終わる） */
const SEGMENT_LEVEL: ReadonlySet<number> = new Set([
    ID.seekHead,
    ID.info,
    ID.tracks,
    ID.cluster,
    ID.cues,
    ID.tags,
    ID.attachments,
    ID.chapters,
]);
const REMOVED: ReadonlySet<number> = new Set([ID.tags, ID.attachments, ID.chapters]);
const REMOVED_IN_INFO: ReadonlySet<number> = new Set([
    ID.title,
    ID.dateUtc,
    ID.segmentFilename,
    ID.prevFilename,
    ID.nextFilename,
]);
const VIDEO_TRACK = 1;
const PLAYED_TRACKS: ReadonlySet<number> = new Set([VIDEO_TRACK, 2]);

interface Element {
    id: number;
    start: number;
    /** 中身の始まり（ID と大きさの後ろ） */
    data: number;
    /** 大きさが分からない（全部 1）なら null */
    size: number | null;
}

interface Placed extends Element {
    end: number;
}

interface Size {
    width: number;
    height: number;
}

class Malformed extends Error {}
class Refused extends Error {}

const BROKEN = '動画として読めません（壊れているか、途中で切れています）';
const fail = (code: 'unsupported' | 'undecodable', message: string): VideoScan => ({ ok: false, code, message });

/** 先頭が EBML の頭か */
export const isEbml = (bytes: Uint8Array): boolean =>
    bytes.length >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3;

/** 先頭の 1 の位置で長さの決まる数（1〜maxLength バイト）。marker を残すかは呼ぶ側 */
function vintLength(first: number, maxLength: number): number {
    const length = first === 0 ? 9 : 8 - Math.floor(Math.log2(first));
    if (length > maxLength) throw new Malformed();
    return length;
}

/** 1 回の検査で使う、数に上限のある要素の読み手 */
function elementReader(bytes: Uint8Array) {
    const spend = createBudget(WEBM_LIMITS.elements);

    const read = (at: number, limit: number): Element => {
        spend();
        const idLength = vintLength(bytes[at] ?? 0, 4);
        if (at + idLength >= limit) throw new Malformed();
        const id = Array.from({ length: idLength }, (_, n) => bytes[at + n] ?? 0).reduce((a, b) => a * 256 + b, 0);
        const sizeAt = at + idLength;
        const sizeLength = vintLength(bytes[sizeAt] ?? 0, 8);
        if (sizeAt + sizeLength > limit) throw new Malformed();
        const marker = 0x80 >> (sizeLength - 1);
        const digits = [(bytes[sizeAt] ?? 0) & (marker - 1), ...bytes.subarray(sizeAt + 1, sizeAt + sizeLength)];
        const unknown = digits[0] === marker - 1 && digits.slice(1).every((b) => b === 0xff);
        const size = digits.reduce((a, b) => a * 256 + b, 0);
        return { id, start: at, data: sizeAt + sizeLength, size: unknown ? null : size };
    };

    /** 大きさの分かった子を [from, to) から順に読む（大きさの分からない子は認めない） */
    const children = (from: number, to: number): Placed[] => {
        const out: Placed[] = [];
        const cursor = { at: from };
        while (cursor.at < to) {
            if (out.length >= WEBM_LIMITS.children) throw new TooComplex();
            const element = read(cursor.at, to);
            if (element.size === null || element.size > to - element.data) throw new Malformed();
            const end = element.data + element.size;
            out.push({ ...element, end });
            cursor.at = end;
        }
        return out;
    };

    /** 大きさの分からない Cluster の終わり（Segment の直下の要素が出てきたところ・Segment の終わり） */
    const unknownClusterEnd = (from: number, to: number): number => {
        const cursor = { at: from };
        while (cursor.at < to) {
            const element = read(cursor.at, to);
            if (SEGMENT_LEVEL.has(element.id) || element.id === ID.ebml || element.id === ID.segment) return cursor.at;
            if (element.size === null || element.size > to - element.data) throw new Malformed();
            cursor.at = element.data + element.size;
        }
        return to;
    };

    return { read, children, unknownClusterEnd };
}
type ElementReader = ReturnType<typeof elementReader>;

/** 長さ length（2 以上）の Void。大きさは収まる一番短い形で書く */
export function voidHeader(length: number): Uint8Array {
    const sizeLength = [1, 2, 3, 4, 5, 6, 7, 8].find((n) => length - 1 - n <= 2 ** (7 * n) - 2);
    if (length < 2 || !sizeLength) throw new RangeError(`Void にできない長さ: ${length}`);
    const size = length - 1 - sizeLength;
    const digits = Array.from({ length: sizeLength }, (_, n) => Math.floor(size / 256 ** (sizeLength - 1 - n)) % 256);
    return Uint8Array.from([ID.void, (digits[0] ?? 0) | (0x80 >> (sizeLength - 1)), ...digits.slice(1)]);
}

const voidEdits = (element: { start: number; end: number }): ByteEdit[] => [
    zeroed(element.start, element.end - element.start),
    written(element.start, voidHeader(element.end - element.start)),
];

/** 1 回の検査で使う、数に上限のある書き換えの作り手（越えたら {@link TooComplex}） */
function rewriter() {
    const spend = createBudget(WEBM_LIMITS.rewrites);
    return {
        /** 同じ長さの Void にする */
        voided: (element: { start: number; end: number }): ByteEdit[] => {
            spend();
            return voidEdits(element);
        },
        /** 前からある Void の中身を 0 で埋める（中身が無ければ何もしない） */
        blanked: (element: Placed): ByteEdit[] => {
            if (element.end === element.data) return [];
            spend();
            return [zeroed(element.data, element.end - element.data)];
        },
    };
}
type Rewriter = ReturnType<typeof rewriter>;

/** 1 回の検査で持ち回るもの */
interface Scan {
    bytes: Uint8Array;
    reader: ElementReader;
    rewrite: Rewriter;
}

/** 消す要素を、隣り合うものは 1 つの Void にまとめて消す（細工した小さな要素を並べられても、書き換えを増やさない） */
function voidRuns(rewrite: Rewriter, elements: readonly Placed[]): ByteEdit[] {
    const runs = elements.reduce<Array<{ start: number; end: number }>>((merged, element) => {
        const last = merged.at(-1);
        if (last && last.end === element.start) last.end = element.end;
        else merged.push({ start: element.start, end: element.end });
        return merged;
    }, []);
    return runs.flatMap(rewrite.voided);
}

/** 符号なし整数の要素（8 バイトを越える長さは EBML の決まりの外） */
function uintOf(bytes: Uint8Array, element: Placed): number {
    if (element.end - element.data > WEBM_LIMITS.uintBytes) throw new Malformed();
    return Array.from(bytes.subarray(element.data, element.end)).reduce((a, b) => a * 256 + b, 0);
}

/**
 * 子のうち消すものを Void にし、前からある Void の中身を 0 で埋める。何か変えたら（changedInside は孫を変えたか）、
 * 親の CRC-32 も（合わなくなるので）Void にする
 */
function voidChildren(
    rewrite: Rewriter,
    kids: readonly Placed[],
    removes: (child: Placed) => boolean,
    changedInside = false,
): ByteEdit[] {
    const edits = [
        ...kids.filter((kid) => kid.id !== ID.crc32 && kid.id !== ID.void && removes(kid)).flatMap(rewrite.voided),
        ...kids.filter((kid) => kid.id === ID.void).flatMap(rewrite.blanked),
    ];
    if (edits.length === 0 && !changedInside) return [];
    return [...edits, ...kids.filter((kid) => kid.id === ID.crc32).flatMap(rewrite.voided)];
}

/** Tracks: 映像・音声でないトラックがあれば断り、名前を消し、最初の映像の大きさを読む */
function scanTracks(scan: Scan, tracks: Placed): { edits: ByteEdit[]; size: Size | null } {
    const { bytes, reader } = scan;
    const entries = reader.children(tracks.data, tracks.end);
    const scanned = entries.map((entry) => {
        if (entry.id !== ID.trackEntry) return { edits: [], size: null };
        const fields = reader.children(entry.data, entry.end);
        const type = fields.find((field) => field.id === ID.trackType);
        if (!type || !PLAYED_TRACKS.has(uintOf(bytes, type))) {
            throw new Refused(
                '字幕・位置情報などのトラック（映像・音声でないもの）が入った動画は使えません。映像と音声だけを書き出してから選んでください',
            );
        }
        const edits = voidChildren(scan.rewrite, fields, (field) => field.id === ID.trackName);
        const video = uintOf(bytes, type) === VIDEO_TRACK ? fields.find((field) => field.id === ID.video) : undefined;
        if (!video) return { edits, size: null };
        const dims = reader.children(video.data, video.end);
        const width = dims.find((field) => field.id === ID.pixelWidth);
        const height = dims.find((field) => field.id === ID.pixelHeight);
        const size = width && height ? { width: uintOf(bytes, width), height: uintOf(bytes, height) } : null;
        return { edits, size: size && size.width > 0 && size.height > 0 ? size : null };
    });
    const inner = scanned.flatMap((entry) => entry.edits);
    // TrackEntry の中を書き換えたら、Tracks の CRC-32 も合わなくなる
    const outer = voidChildren(scan.rewrite, entries, () => false, inner.length > 0);
    return { edits: [...inner, ...outer], size: scanned.find((entry) => entry.size)?.size ?? null };
}

const seekTargetsRemoved = ({ bytes, reader }: Scan, seek: Placed): boolean =>
    seek.id === ID.seek &&
    reader
        .children(seek.data, seek.end)
        .some((child) => child.id === ID.seekId && child.end - child.data <= 4 && REMOVED.has(uintOf(bytes, child)));

/** Segment の中を見て書き換えと映像の大きさを集める */
function scanSegment(scan: Scan, from: number, to: number): { edits: ByteEdit[]; size: Size | null } {
    const { reader, rewrite } = scan;
    const found: { edits: ByteEdit[]; removed: Placed[]; size: Size | null; count: number } = {
        edits: [],
        removed: [],
        size: null,
        count: 0,
    };
    const add = (edits: readonly ByteEdit[]) => {
        for (const edit of edits) found.edits.push(edit);
    };
    const cursor = { at: from };
    while (cursor.at < to) {
        found.count += 1;
        if (found.count > WEBM_LIMITS.children) throw new TooComplex();
        const element = reader.read(cursor.at, to);
        if (element.size === null && element.id !== ID.cluster) throw new Malformed();
        if (element.size !== null && element.size > to - element.data) throw new Malformed();
        const end = element.size === null ? reader.unknownClusterEnd(element.data, to) : element.data + element.size;
        const placed: Placed = { ...element, end };
        if (REMOVED.has(element.id)) found.removed.push(placed);
        else if (element.id === ID.void) add(rewrite.blanked(placed));
        else if (element.id === ID.info) {
            add(
                voidChildren(rewrite, reader.children(placed.data, placed.end), (child) =>
                    REMOVED_IN_INFO.has(child.id),
                ),
            );
        } else if (element.id === ID.seekHead) {
            add(
                voidChildren(rewrite, reader.children(placed.data, placed.end), (child) =>
                    seekTargetsRemoved(scan, child),
                ),
            );
        } else if (element.id === ID.tracks) {
            const tracks = scanTracks(scan, placed);
            add(tracks.edits);
            found.size = found.size ?? tracks.size;
        }
        cursor.at = end;
    }
    add(voidRuns(rewrite, found.removed));
    return { edits: found.edits, size: found.size };
}

/** WebM を確かめて、映像の大きさと、メタデータを消す書き換えを返す（先頭が EBML の頭であること）。 */
export function scanWebm(bytes: Uint8Array): VideoScan {
    try {
        const reader = elementReader(bytes);
        const scan: Scan = { bytes, reader, rewrite: rewriter() };
        const header = reader.read(0, bytes.length);
        if (header.id !== ID.ebml || header.size === null || header.size > bytes.length - header.data) {
            return fail('undecodable', BROKEN);
        }
        const headerEnd = header.data + header.size;
        const docType = reader.children(header.data, headerEnd).find((child) => child.id === ID.docType);
        const kind = docType ? ascii(bytes, docType.data, Math.min(docType.end - docType.data, 64)) : '';
        if (kind.replace(/\0+$/, '') !== 'webm') {
            return fail('unsupported', 'MKV（Matroska）は使えません。WebM か MP4 に書き出してから選んでください');
        }

        const found: { edits: ByteEdit[]; size: Size | null; count: number; segments: number } = {
            edits: [],
            size: null,
            count: 0,
            segments: 0,
        };
        const cursor = { at: headerEnd };
        while (cursor.at < bytes.length) {
            found.count += 1;
            if (found.count > WEBM_LIMITS.children) throw new TooComplex();
            const element = reader.read(cursor.at, bytes.length);
            const end = element.size === null ? bytes.length : element.data + element.size;
            if (end > bytes.length) throw new Malformed();
            if (element.id === ID.segment) {
                const segment = scanSegment(scan, element.data, end);
                for (const edit of segment.edits) found.edits.push(edit);
                found.size = found.size ?? segment.size;
                found.segments += 1;
            } else if (element.id === ID.void && element.size !== null) {
                for (const edit of scan.rewrite.blanked({ ...element, end })) found.edits.push(edit);
            } else throw new Malformed();
            cursor.at = end;
        }
        if (found.segments === 0) return fail('undecodable', BROKEN);
        if (!found.size) return fail('unsupported', '映像の入った MP4・WebM の動画を選んでください');
        if (found.size.width > WEBM_LIMITS.edge || found.size.height > WEBM_LIMITS.edge) {
            return fail('unsupported', `動画の幅・高さは ${WEBM_LIMITS.edge} までです`);
        }
        return { ok: true, ...found.size, edits: mergeZeros(found.edits) };
    } catch (error) {
        if (error instanceof Refused) return fail('unsupported', error.message);
        if (error instanceof Malformed || error instanceof TooComplex) return fail('undecodable', BROKEN);
        throw error;
    }
}
