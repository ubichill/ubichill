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

/** count 個の 32 ビットの数の表（大きな表を引数に広げずに作る） */
export const u32Table = (count: number, value: (n: number) => number): Uint8Array =>
    Uint8Array.from({ length: count * 4 }, (_, k) => (value(Math.floor(k / 4)) >>> (24 - (k % 4) * 8)) & 255);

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

export const hdlr = (handler: string, name = 'SecretCam Handler') =>
    fullBox('hdlr', 0, u32(0), handler, new Array(12).fill(0), name, [0]);

/**
 * 映像の標本の記述（VisualSampleEntry）。compressor は compressorname に入れる名前（先頭の 1 バイトが長さ、合わせて 32 バイト）
 */
export function visualSampleEntry(
    type: string,
    options: { width: number; height: number; compressor: string; children?: Uint8Array[] },
): Uint8Array {
    return box(
        type,
        new Array(6).fill(0),
        u16(1),
        new Array(16).fill(0),
        u16(options.width),
        u16(options.height),
        u32(0x480000),
        u32(0x480000),
        u32(0),
        u16(1),
        [options.compressor.length],
        options.compressor,
        new Array(31 - options.compressor.length).fill(0),
        u16(0x18),
        u16(0xffff),
        ...(options.children ?? []),
    );
}

/**
 * 標本の表。chunks は各 chunk の場所、runs は stsc の（最初の chunk, chunk ごとの標本の数）、sizes は標本の大きさ、
 * sampleEntries は stsd の中の標本の記述
 */
export function stbl(table: {
    chunks: number[];
    runs: Array<[number, number]>;
    sizes: number[];
    wide?: boolean;
    sampleEntries?: Uint8Array[];
}): Uint8Array {
    const offsets = table.wide
        ? fullBox('co64', 0, u32(table.chunks.length), ...table.chunks.map(u64))
        : fullBox('stco', 0, u32(table.chunks.length), ...table.chunks.map(u32));
    return box(
        'stbl',
        fullBox('stsd', 0, u32(table.sampleEntries?.length ?? 0), ...(table.sampleEntries ?? [])),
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
    /** 標本の表（既定は空の表）。null なら表の無い stbl */
    table?: Parameters<typeof stbl>[0] | null;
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
                options.table === null ? box('stbl') : stbl(options.table ?? { chunks: [], runs: [], sizes: [] }),
            ),
        ),
        ...(options.extra ?? []),
    );
}

export const XMP_UUID = [
    0xbe, 0x7a, 0xcf, 0xcb, 0x97, 0xa9, 0x42, 0xe8, 0x9c, 0x71, 0x99, 0x94, 0x91, 0xe3, 0xaf, 0xac,
];

/** mdat の中身（並びの順）。映像・音声の標本のほかに、GPS の track の標本と、どこからも指されない埋め込みの画像がある */
export const SAMPLE_MDAT = {
    video1: { at: 0, text: 'VIDEOFRAME' },
    gps1: { at: 10, text: 'GPS-1' },
    gps2: { at: 15, text: 'GPS-0002' },
    audio: { at: 23, text: 'AUDIO' },
    exif: { at: 28, text: 'EXIF-THUMB' },
    video2: { at: 38, text: 'VIDEO2' },
} as const;

/**
 * 位置情報などを含む MP4（映像・音声・GPS の track と、moov・トップレベルの位置情報・機種・XMP・消し残し）。
 * mdat の中は {@link SAMPLE_MDAT}。moov の後ろに置き、場所は組み立ててから求める。
 */
export function sampleMp4(options: { fragmented?: boolean; wideOffsets?: boolean; extraTop?: Uint8Array[] } = {}) {
    const free = box('free', 'old-secret');
    const xmp = box('uuid', XMP_UUID, '<x:xmpmeta>secret-author</x:xmpmeta>');
    const head = ftyp('isom', ['isom', 'iso2', 'avc1', 'mp41']);
    const m = SAMPLE_MDAT;
    const moovOf = (d: number) =>
        box(
            'moov',
            mvhd(),
            trak({
                handler: 'vide',
                width: 1920,
                height: 1080,
                table: {
                    chunks: [d + m.video1.at, d + m.video2.at],
                    runs: [[1, 1]],
                    sizes: [m.video1.text.length, m.video2.text.length],
                    wide: options.wideOffsets,
                },
                extra: [box('udta', box('\u00a9xyz', '+35.6895+139.6917/'))],
            }),
            trak({
                handler: 'soun',
                table: { chunks: [d + m.audio.at], runs: [[1, 1]], sizes: [m.audio.text.length] },
            }),
            trak({
                handler: 'meta',
                table: {
                    chunks: [d + m.gps1.at, d + m.gps2.at],
                    runs: [
                        [1, 1],
                        [2, 1],
                    ],
                    sizes: [m.gps1.text.length, m.gps2.text.length],
                },
            }),
            ...(options.fragmented ? [box('mvex', fullBox('trex', 0, new Array(20).fill(0)))] : []),
            box('udta', box('\u00a9xyz', '+35.6895+139.6917/'), box('\u00a9mak', 'SecretPhone')),
            box(
                'meta',
                fullBox('hdlr', 0, u32(0), 'mdta', new Array(13).fill(0)),
                box('keys', 'com.apple.quicktime.location.ISO6709'),
            ),
        );
    const extraTop = options.extraTop ?? [];
    const before =
        head.length + moovOf(0).length + free.length + xmp.length + extraTop.reduce((n, b) => n + b.length, 0);
    const mdatData = before + 8;
    const bytes = concat(
        head,
        moovOf(mdatData),
        free,
        xmp,
        ...extraTop,
        box('mdat', ...Object.values(m).map((part) => part.text)),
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
    segmentFilename: 0x7384,
    prevFilename: 0x3c83ab,
    nextFilename: 0x3e83bb,
    crc32: 0xbf,
    tracks: 0x1654ae6b,
    trackEntry: 0xae,
    trackNumber: 0xd7,
    trackType: 0x83,
    trackName: 0x536e,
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
    chapters: 0x1043a770,
    editionEntry: 0x45b9,
    chapterAtom: 0xb6,
    chapterDisplay: 0x80,
    chapString: 0x85,
    void: 0xec,
} as const;

const E = EBML_ID;

export const ebmlHeader = (docType = 'webm') =>
    el(E.ebml, el(0x4286, uint(1)), el(E.docType, docType), el(0x4287, uint(4)));

/** 音声と映像のトラック（どちらも名前付き）。extra は足すトラック（字幕など） */
export const tracks = (video: { width: number; height: number } | null, extra: Uint8Array[] = []) =>
    el(
        E.tracks,
        el(E.trackEntry, el(E.trackNumber, uint(1)), el(E.trackType, uint(2)), el(E.trackName, 'Secret Mic')),
        ...(video
            ? [
                  el(
                      E.trackEntry,
                      el(E.trackNumber, uint(2)),
                      el(E.trackType, uint(1)),
                      el(E.trackName, 'Secret Cam'),
                      el(E.video, el(E.pixelWidth, uint(video.width)), el(E.pixelHeight, uint(video.height))),
                  ),
              ]
            : []),
        ...extra,
    );

/** 字幕（0x11）・メタデータ（0x21）などのトラック */
export const otherTrack = (type: number) =>
    el(E.trackEntry, el(E.trackNumber, uint(9)), el(E.trackType, uint(type)), el(E.trackName, 'GPS'));

export const tags = (secret: string, sizeLength = 0) => {
    const tag = el(E.tag, el(E.simpleTag, el(E.tagName, 'LOCATION'), el(E.tagString, secret)));
    return sizeLength > 0 ? elSized(E.tags, sizeLength, tag) : el(E.tags, tag);
};

/** MediaRecorder のような、大きさの分からない Segment・Cluster の WebM。Tags・Attachments は Cluster の後ろ */
export function sampleWebm(
    options: {
        title?: string;
        unknownSizes?: boolean;
        video?: { width: number; height: number } | null;
        extraTracks?: Uint8Array[];
    } = {},
) {
    const children = [
        el(
            E.seekHead,
            el(E.seek, el(E.seekId, uint(E.info)), el(E.seekPosition, uint(100))),
            el(E.seek, el(E.seekId, uint(E.tags)), el(E.seekPosition, uint(2000))),
            el(E.seek, el(E.seekId, uint(E.chapters)), el(E.seekPosition, uint(3000))),
        ),
        el(
            E.info,
            el(E.timecodeScale, uint(1_000_000)),
            el(E.muxingApp, 'KeptMuxer'),
            el(E.writingApp, 'KeptWriter'),
            el(E.title, options.title ?? 'my secret trip'),
            el(E.dateUtc, u64(123456789)),
            el(E.segmentFilename, 'secret-file.webm'),
            el(E.crc32, [1, 2, 3, 4]),
        ),
        tracks(options.video === undefined ? { width: 640, height: 360 } : options.video, options.extraTracks),
        options.unknownSizes === false
            ? el(E.cluster, el(E.timecode, uint(0)), el(E.simpleBlock, 'FRAMEDATA'))
            : elUnknown(E.cluster, el(E.timecode, uint(0)), el(E.simpleBlock, 'FRAMEDATA')),
        options.unknownSizes === false
            ? el(E.cluster, el(E.timecode, uint(40)), el(E.simpleBlock, 'FRAME2'))
            : elUnknown(E.cluster, el(E.timecode, uint(40)), el(E.simpleBlock, 'FRAME2')),
        tags('+35.6895+139.6917'),
        el(E.attachments, el(E.attachedFile, el(E.fileData, 'secretjpeg'))),
        el(E.chapters, el(E.editionEntry, el(E.chapterAtom, el(E.chapterDisplay, el(E.chapString, 'secret chapter'))))),
    ];
    const segment = options.unknownSizes === false ? el(E.segment, ...children) : elUnknown(E.segment, ...children);
    return concat(ebmlHeader(), segment);
}
