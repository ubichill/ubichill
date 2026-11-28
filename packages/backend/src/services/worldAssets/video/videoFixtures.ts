/** テストで使う MP4・WebM を組み立てる（本物の動画の形だけをまねる。中身の映像は無い）。 */

type Part = Uint8Array | readonly number[] | string;

const encoder = new TextEncoder();

export function concat(...parts: Part[]): Uint8Array {
    const arrays = parts.map((part) =>
        typeof part === 'string' ? encoder.encode(part) : part instanceof Uint8Array ? part : Uint8Array.from(part),
    );
    const out = new Uint8Array(arrays.reduce((sum, a) => sum + a.length, 0));
    arrays.reduce((at, a) => {
        out.set(a, at);
        return at + a.length;
    }, 0);
    return out;
}

export const u16 = (n: number): number[] => [(n >>> 8) & 255, n & 255];
export const u32 = (n: number): number[] => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
export const u64 = (n: number): number[] => [...u32(Math.floor(n / 2 ** 32)), ...u32(n >>> 0)];

/** 中に bytes を含むか（消したはずの文字が残っていないか確かめる） */
export const contains = (haystack: Uint8Array, needle: string): boolean =>
    Buffer.from(haystack).includes(Buffer.from(needle));

export const indexOf = (haystack: Uint8Array, needle: string): number =>
    Buffer.from(haystack).indexOf(Buffer.from(needle));

// ---- MP4 ----

/** 箱の種類の 4 文字（© は UTF-8 にせず 1 バイトの 0xA9） */
const fourcc = (type: string): number[] => Array.from(type, (c) => c.charCodeAt(0));

export const box = (type: string, ...parts: Part[]): Uint8Array => {
    const body = concat(...parts);
    return concat(u32(8 + body.length), fourcc(type), body);
};

/** 64 ビットの大きさ（size = 1）で書いた箱 */
export const largeBox = (type: string, ...parts: Part[]): Uint8Array => {
    const body = concat(...parts);
    return concat(u32(1), fourcc(type), u64(16 + body.length), body);
};

export const fullBox = (type: string, version: number, ...parts: Part[]): Uint8Array =>
    box(type, [version, 0, 0, 0], ...parts);

export const ftyp = (major: string, compatible: string[]): Uint8Array => box('ftyp', major, u32(0x200), ...compatible);

const IDENTITY = [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000];
const ROTATE_90 = [0, 0x10000, 0, -0x10000, 0, 0, 0, 0, 0x40000000];

export const mvhd = (created = 0x11111111) =>
    fullBox('mvhd', 0, u32(created), u32(created + 1), u32(1000), u32(5000), new Array(80).fill(0));

export function tkhd(options: { width: number; height: number; version?: 0 | 1; rotate?: boolean; created?: number }) {
    const created = options.created ?? 0x33333333;
    const times =
        options.version === 1
            ? concat(u64(created), u64(created + 1), u32(1), u32(0), u64(5000))
            : concat(u32(created), u32(created + 1), u32(1), u32(0), u32(5000));
    const matrix = (options.rotate ? ROTATE_90 : IDENTITY).flatMap((n) => u32(n >>> 0));
    return fullBox(
        'tkhd',
        options.version ?? 0,
        times,
        new Array(16).fill(0),
        matrix,
        u32(options.width * 0x10000),
        u32(options.height * 0x10000),
    );
}

export const mdhd = (created = 0x55555555) =>
    fullBox('mdhd', 0, u32(created), u32(created + 1), u32(1000), u32(5000), u16(0x55c4), u16(0));

export const hdlr = (handler: string, name = 'Handler') =>
    fullBox('hdlr', 0, u32(0), handler, new Array(12).fill(0), name, [0]);

/** 標本の表。chunks は各 chunk の場所、runs は stsc の（最初の chunk, chunk ごとの標本の数）、sizes は標本の大きさ */
export function stbl(table: {
    chunks: number[];
    runs: Array<[number, number]>;
    sizes: number[];
    wide?: boolean;
}): Uint8Array {
    const offsets = table.wide
        ? fullBox('co64', 0, u32(table.chunks.length), ...table.chunks.map(u64))
        : fullBox('stco', 0, u32(table.chunks.length), ...table.chunks.map(u32));
    return box(
        'stbl',
        fullBox('stsd', 0, u32(0)),
        fullBox('stts', 0, u32(0)),
        fullBox(
            'stsc',
            0,
            u32(table.runs.length),
            ...table.runs.map(([first, count]) => [...u32(first), ...u32(count), ...u32(1)]),
        ),
        fullBox('stsz', 0, u32(0), u32(table.sizes.length), ...table.sizes.map(u32)),
        offsets,
    );
}

export function trak(options: {
    handler: string;
    width?: number;
    height?: number;
    tkhdVersion?: 0 | 1;
    rotate?: boolean;
    table?: Parameters<typeof stbl>[0];
    extra?: Uint8Array[];
}): Uint8Array {
    return box(
        'trak',
        tkhd({
            width: options.width ?? 0,
            height: options.height ?? 0,
            version: options.tkhdVersion,
            rotate: options.rotate,
        }),
        box(
            'mdia',
            mdhd(),
            hdlr(options.handler),
            box(
                'minf',
                options.handler === 'vide' ? fullBox('vmhd', 0, new Array(8).fill(0)) : fullBox('nmhd', 0),
                box('dinf', fullBox('dref', 0, u32(1), fullBox('url ', 0))),
                options.table ? stbl(options.table) : box('stbl'),
            ),
        ),
        ...(options.extra ?? []),
    );
}

export const XMP_UUID = [
    0xbe, 0x7a, 0xcf, 0xcb, 0x97, 0xa9, 0x42, 0xe8, 0x9c, 0x71, 0x99, 0x94, 0x91, 0xe3, 0xaf, 0xac,
];

/**
 * 位置情報などを含む MP4。mdat の中は、映像の標本（VIDEOFRAME）と GPS の track の標本（GPS-1・GPS-0002）。
 * moov の後ろに置き、場所は組み立ててから求める。
 */
export function sampleMp4(options: { fragmented?: boolean; wideOffsets?: boolean; extraTop?: Uint8Array[] } = {}) {
    const free = box('free', 'old-secret');
    const xmp = box('uuid', XMP_UUID, '<x:xmpmeta>secret-author</x:xmpmeta>');
    const head = ftyp('isom', ['isom', 'iso2', 'avc1', 'mp41']);
    const moovOf = (mdatData: number) =>
        box(
            'moov',
            mvhd(),
            trak({
                handler: 'vide',
                width: 1920,
                height: 1080,
                table: { chunks: [mdatData], runs: [[1, 1]], sizes: [10] },
                extra: [box('udta', box('©xyz', '+35.6895+139.6917/'))],
            }),
            trak({
                handler: 'meta',
                table: {
                    chunks: [mdatData + 10, mdatData + 15],
                    runs: [
                        [1, 1],
                        [2, 1],
                    ],
                    sizes: [5, 8],
                    wide: options.wideOffsets,
                },
            }),
            ...(options.fragmented ? [box('mvex', fullBox('trex', 0, new Array(20).fill(0)))] : []),
            box('udta', box('©xyz', '+35.6895+139.6917/'), box('©mak', 'SecretPhone')),
            box(
                'meta',
                fullBox('hdlr', 0, u32(0), 'mdta', new Array(13).fill(0)),
                box('keys', 'com.apple.quicktime.location.ISO6709'),
            ),
        );
    const before =
        head.length +
        moovOf(0).length +
        free.length +
        xmp.length +
        (options.extraTop ?? []).reduce((s, b) => s + b.length, 0);
    const mdatData = before + 8;
    const bytes = concat(
        head,
        moovOf(mdatData),
        free,
        xmp,
        ...(options.extraTop ?? []),
        box('mdat', 'VIDEOFRAME', 'GPS-1', 'GPS-0002'),
    );
    return { bytes, mdatData };
}

// ---- WebM（EBML） ----

/** 大きさの数（length を決めなければ一番短い形） */
export function ebmlSize(n: number, length?: number): number[] {
    const fit = length ?? [1, 2, 3, 4, 5, 6, 7, 8].find((l) => n <= 2 ** (7 * l) - 2) ?? 8;
    const digits = Array.from({ length: fit }, (_, i) => Math.floor(n / 256 ** (fit - 1 - i)) % 256);
    return [(digits[0] ?? 0) | (0x80 >> (fit - 1)), ...digits.slice(1)];
}

const idBytes = (id: number): number[] => {
    const length = id > 0xffffff ? 4 : id > 0xffff ? 3 : id > 0xff ? 2 : 1;
    return Array.from({ length }, (_, i) => Math.floor(id / 256 ** (length - 1 - i)) % 256);
};

export const el = (id: number, ...parts: Part[]): Uint8Array => {
    const body = concat(...parts);
    return concat(idBytes(id), ebmlSize(body.length), body);
};

/** 大きさを sizeLength バイトで書いた要素（短くできても長く書く書き出しがある） */
export const elSized = (id: number, sizeLength: number, ...parts: Part[]): Uint8Array => {
    const body = concat(...parts);
    return concat(idBytes(id), ebmlSize(body.length, sizeLength), body);
};

/** 大きさの分からない要素（MediaRecorder の Segment・Cluster） */
export const elUnknown = (id: number, ...parts: Part[]): Uint8Array =>
    concat(idBytes(id), [0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff], ...parts);

export const uint = (n: number): number[] => {
    const length = Math.max(1, Math.ceil(Math.log2(n + 1) / 8));
    return Array.from({ length }, (_, i) => Math.floor(n / 256 ** (length - 1 - i)) % 256);
};

export const EBML_ID = {
    ebml: 0x1a45dfa3,
    docType: 0x4282,
    segment: 0x18538067,
    seekHead: 0x114d9b74,
    seek: 0x4dbb,
    seekId: 0x53ab,
    seekPosition: 0x53ac,
    info: 0x1549a966,
    timecodeScale: 0x2ad7b1,
    muxingApp: 0x4d80,
    writingApp: 0x5741,
    title: 0x7ba9,
    dateUtc: 0x4461,
    crc32: 0xbf,
    tracks: 0x1654ae6b,
    trackEntry: 0xae,
    trackNumber: 0xd7,
    trackType: 0x83,
    video: 0xe0,
    pixelWidth: 0xb0,
    pixelHeight: 0xba,
    cluster: 0x1f43b675,
    timecode: 0xe7,
    simpleBlock: 0xa3,
    cues: 0x1c53bb6b,
    tags: 0x1254c367,
    tag: 0x7373,
    simpleTag: 0x67c8,
    tagName: 0x45a3,
    tagString: 0x4487,
    attachments: 0x1941a469,
    attachedFile: 0x61a7,
    fileData: 0x465c,
    void: 0xec,
} as const;

const E = EBML_ID;

export const ebmlHeader = (docType = 'webm') =>
    el(E.ebml, el(0x4286, uint(1)), el(E.docType, docType), el(0x4287, uint(4)));

export const tracks = (video: { width: number; height: number } | null) =>
    el(
        E.tracks,
        el(E.trackEntry, el(E.trackNumber, uint(1)), el(E.trackType, uint(2))),
        ...(video
            ? [
                  el(
                      E.trackEntry,
                      el(E.trackNumber, uint(2)),
                      el(E.trackType, uint(1)),
                      el(E.video, el(E.pixelWidth, uint(video.width)), el(E.pixelHeight, uint(video.height))),
                  ),
              ]
            : []),
    );

export const tags = (secret: string, sizeLength = 0) => {
    const tag = el(E.tag, el(E.simpleTag, el(E.tagName, 'LOCATION'), el(E.tagString, secret)));
    return sizeLength > 0 ? elSized(E.tags, sizeLength, tag) : el(E.tags, tag);
};

/** MediaRecorder のような、大きさの分からない Segment・Cluster の WebM。Tags・Attachments は Cluster の後ろ */
export function sampleWebm(
    options: { title?: string; unknownSizes?: boolean; video?: { width: number; height: number } | null } = {},
) {
    const children = [
        el(
            E.seekHead,
            el(E.seek, el(E.seekId, uint(E.info)), el(E.seekPosition, uint(100))),
            el(E.seek, el(E.seekId, uint(E.tags)), el(E.seekPosition, uint(2000))),
        ),
        el(
            E.info,
            el(E.timecodeScale, uint(1_000_000)),
            el(E.muxingApp, 'KeptMuxer'),
            el(E.writingApp, 'KeptWriter'),
            el(E.title, options.title ?? 'my secret trip'),
            el(E.dateUtc, u64(123456789)),
            el(E.crc32, [1, 2, 3, 4]),
        ),
        tracks(options.video === undefined ? { width: 640, height: 360 } : options.video),
        options.unknownSizes === false
            ? el(E.cluster, el(E.timecode, uint(0)), el(E.simpleBlock, 'FRAMEDATA'))
            : elUnknown(E.cluster, el(E.timecode, uint(0)), el(E.simpleBlock, 'FRAMEDATA')),
        options.unknownSizes === false
            ? el(E.cluster, el(E.timecode, uint(40)), el(E.simpleBlock, 'FRAME2'))
            : elUnknown(E.cluster, el(E.timecode, uint(40)), el(E.simpleBlock, 'FRAME2')),
        tags('+35.6895+139.6917'),
        el(E.attachments, el(E.attachedFile, el(E.fileData, 'secretjpeg'))),
    ];
    const segment = options.unknownSizes === false ? el(E.segment, ...children) : elUnknown(E.segment, ...children);
    return concat(ebmlHeader(), segment);
}
