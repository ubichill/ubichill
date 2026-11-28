/**
 * WebM（EBML）を読んで、置いてよい形にする書き換えを求める（変換はしない）。
 * - Tags（撮った場所・機種などの自由な記録）と Attachments（WebM には無いが、Matroska の書き出しで付くことがある）を、
 *   同じ長さの Void にする。SeekHead のそれらを指す Seek も Void にする。
 * - Info の Title・DateUTC を Void にする。
 * - 書き換えた要素の親に CRC-32 があれば、それも Void にする（合わなくなるため）。
 * 長さはどこも変えないので、Cues・SeekHead の位置はそのまま使える。
 */
import { ascii, type ByteEdit, written, zeroed } from './byteEdits';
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
    tracks: 0x1654ae6b,
    trackEntry: 0xae,
    trackType: 0x83,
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
const REMOVED: ReadonlySet<number> = new Set([ID.tags, ID.attachments]);
const REMOVED_IN_INFO: ReadonlySet<number> = new Set([ID.title, ID.dateUtc]);
const VIDEO_TRACK = 1;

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

function readElement(bytes: Uint8Array, at: number, limit: number): Element {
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
}

/** 大きさの分かった子を [from, to) から順に読む（大きさの分からない子は認めない） */
function readChildren(bytes: Uint8Array, from: number, to: number): Placed[] {
    const out: Placed[] = [];
    const cursor = { at: from };
    while (cursor.at < to) {
        const element = readElement(bytes, cursor.at, to);
        if (element.size === null || element.size > to - element.data) throw new Malformed();
        const end = element.data + element.size;
        out.push({ ...element, end });
        cursor.at = end;
    }
    return out;
}

/** 大きさの分からない Cluster の終わり（Segment の直下の要素が出てきたところ・Segment の終わり） */
function unknownClusterEnd(bytes: Uint8Array, from: number, to: number): number {
    const cursor = { at: from };
    while (cursor.at < to) {
        const element = readElement(bytes, cursor.at, to);
        if (SEGMENT_LEVEL.has(element.id) || element.id === ID.ebml || element.id === ID.segment) return cursor.at;
        if (element.size === null || element.size > to - element.data) throw new Malformed();
        cursor.at = element.data + element.size;
    }
    return to;
}

/** 長さ length（2 以上）の Void。大きさは収まる一番短い形で書く */
export function voidHeader(length: number): Uint8Array {
    const sizeLength = [1, 2, 3, 4, 5, 6, 7, 8].find((n) => length - 1 - n <= 2 ** (7 * n) - 2);
    if (length < 2 || !sizeLength) throw new RangeError(`Void にできない長さ: ${length}`);
    const size = length - 1 - sizeLength;
    const digits = Array.from({ length: sizeLength }, (_, n) => Math.floor(size / 256 ** (sizeLength - 1 - n)) % 256);
    return Uint8Array.from([ID.void, (digits[0] ?? 0) | (0x80 >> (sizeLength - 1)), ...digits.slice(1)]);
}

const voidEdits = (element: Placed): ByteEdit[] => [
    zeroed(element.start, element.end - element.start),
    written(element.start, voidHeader(element.end - element.start)),
];

const uintOf = (bytes: Uint8Array, element: Placed): number =>
    Array.from(bytes.subarray(element.data, element.end)).reduce((a, b) => a * 256 + b, 0);

/** 子のうち消すもの（と、何か消すなら CRC-32）を Void にする */
function voidChildren(bytes: Uint8Array, parent: Placed, removes: (child: Placed) => boolean): ByteEdit[] {
    const kids = readChildren(bytes, parent.data, parent.end);
    const removed = kids.filter(removes);
    if (removed.length === 0) return [];
    return [...removed, ...kids.filter((kid) => kid.id === ID.crc32)].flatMap(voidEdits);
}

const seekTargetsRemoved = (bytes: Uint8Array, seek: Placed): boolean =>
    seek.id === ID.seek &&
    readChildren(bytes, seek.data, seek.end).some(
        (child) => child.id === ID.seekId && REMOVED.has(uintOf(bytes, child)),
    );

function videoSize(bytes: Uint8Array, tracks: Placed): Size | null {
    for (const entry of readChildren(bytes, tracks.data, tracks.end)) {
        if (entry.id !== ID.trackEntry) continue;
        const fields = readChildren(bytes, entry.data, entry.end);
        const type = fields.find((field) => field.id === ID.trackType);
        const video = fields.find((field) => field.id === ID.video);
        if (!type || uintOf(bytes, type) !== VIDEO_TRACK || !video) continue;
        const dims = readChildren(bytes, video.data, video.end);
        const width = dims.find((field) => field.id === ID.pixelWidth);
        const height = dims.find((field) => field.id === ID.pixelHeight);
        if (width && height && uintOf(bytes, width) > 0 && uintOf(bytes, height) > 0) {
            return { width: uintOf(bytes, width), height: uintOf(bytes, height) };
        }
    }
    return null;
}

/** Segment の中を見て書き換えと映像の大きさを集める */
function scanSegment(bytes: Uint8Array, from: number, to: number): { edits: ByteEdit[]; size: Size | null } {
    const edits: ByteEdit[] = [];
    const found: { size: Size | null } = { size: null };
    const cursor = { at: from };
    while (cursor.at < to) {
        const element = readElement(bytes, cursor.at, to);
        if (element.size === null && element.id !== ID.cluster) throw new Malformed();
        if (element.size !== null && element.size > to - element.data) throw new Malformed();
        const end = element.size === null ? unknownClusterEnd(bytes, element.data, to) : element.data + element.size;
        const placed: Placed = { ...element, end };
        if (REMOVED.has(element.id)) edits.push(...voidEdits(placed));
        else if (element.id === ID.info) {
            edits.push(...voidChildren(bytes, placed, (child) => REMOVED_IN_INFO.has(child.id)));
        } else if (element.id === ID.seekHead) {
            edits.push(...voidChildren(bytes, placed, (child) => seekTargetsRemoved(bytes, child)));
        } else if (element.id === ID.tracks && !found.size) found.size = videoSize(bytes, placed);
        cursor.at = end;
    }
    return { edits, size: found.size };
}

/** WebM を確かめて、映像の大きさと、メタデータを消す書き換えを返す（先頭が EBML の頭であること）。 */
export function scanWebm(bytes: Uint8Array): VideoScan {
    try {
        const header = readElement(bytes, 0, bytes.length);
        if (header.id !== ID.ebml || header.size === null || header.size > bytes.length - header.data) {
            return fail('undecodable', BROKEN);
        }
        const headerEnd = header.data + header.size;
        const docType = readChildren(bytes, header.data, headerEnd).find((child) => child.id === ID.docType);
        const kind = docType ? ascii(bytes, docType.data, docType.end - docType.data).replace(/\0+$/, '') : '';
        if (kind !== 'webm') {
            return fail('unsupported', 'MKV（Matroska）は使えません。WebM か MP4 に書き出してから選んでください');
        }

        const edits: ByteEdit[] = [];
        const found: { size: Size | null; segments: number } = { size: null, segments: 0 };
        const cursor = { at: headerEnd };
        while (cursor.at < bytes.length) {
            const element = readElement(bytes, cursor.at, bytes.length);
            const end = element.size === null ? bytes.length : element.data + element.size;
            if (end > bytes.length) throw new Malformed();
            if (element.id === ID.segment) {
                const segment = scanSegment(bytes, element.data, end);
                edits.push(...segment.edits);
                found.size = found.size ?? segment.size;
                found.segments += 1;
            } else if (element.id !== ID.void || element.size === null) throw new Malformed();
            cursor.at = end;
        }
        if (found.segments === 0) return fail('undecodable', BROKEN);
        if (!found.size) return fail('unsupported', '映像の入った MP4・WebM の動画を選んでください');
        return { ok: true, ...found.size, edits };
    } catch (error) {
        if (error instanceof Malformed) return fail('undecodable', BROKEN);
        throw error;
    }
}
