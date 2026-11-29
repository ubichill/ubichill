/**
 * dev サーバーの URL の解釈（純粋）。世代の URL は不変で、パスの各要素は厳しく検査する
 * （成果物はメモリの Map から引くので辿り上がりは起きないが、形の違うものは早く 404 にする）。
 */
import { extname } from 'node:path';

export type DevRoute =
    | { kind: 'events' }
    | { kind: 'reconfigure' }
    | { kind: 'lock'; buildId: string }
    | { kind: 'mod-file'; buildId: string; modId: string; version: string; file: string }
    | { kind: 'realtime' }
    | { kind: 'world-asset'; dir: string; file: string }
    | { kind: 'asset'; file: string }
    | { kind: 'page' }
    | { kind: 'not-found' };

const BUILD_ID = /^[A-Za-z0-9_-]+$/;
const MOD_ID = /^[a-z0-9-]+$/;
const VERSION = /^\d+\.\d+\.\d+(?:[-+][A-Za-z0-9.-]+)?$/;
const SEGMENT = /^[A-Za-z0-9._@-]+$/;

/**
 * ワールドの URL の置き場所。`<この下>/<素材の世代>/<名前>.yaml` をワールドの URL にし、素材は隣の
 * `<名前>.assets/<パス>` で配る（読む側は、読んだワールドの URL から素材の URL を決める）。
 */
export const DEV_WORLD_PATH = '/__ubichill/world';

/** 素材のパス（作者が付けた名前なので、世代の成果物より広く日本語なども通す）。`..`・空・`/`・`\`・制御文字は断る */
function worldAssetPath(segments: readonly string[]): string | null {
    if (segments.length === 0) return null;
    const unsafe = (segment: string) =>
        segment === '' ||
        segment === '.' ||
        segment === '..' ||
        /[/\\]/.test(segment) ||
        Array.from(segment).some((ch) => ch.charCodeAt(0) < 0x20 || ch === '\u007f');
    return segments.some(unsafe) ? null : segments.join('/');
}

/** パスの残り（`a/b/c`）が安全な相対パスか（`..`・空・`\`・不正な文字を含まない）。 */
export function safeRelativePath(segments: readonly string[]): string | null {
    if (segments.length === 0) return null;
    for (const segment of segments) {
        if (segment === '..' || segment === '.' || !SEGMENT.test(segment)) return null;
    }
    return segments.join('/');
}

export function matchRoute(method: string, pathname: string): DevRoute {
    const segments = pathname
        .split('/')
        .slice(1)
        .map((s) => {
            try {
                return decodeURIComponent(s);
            } catch {
                return '\u0000';
            }
        });
    if (pathname === '/__ubichill/events') return method === 'GET' ? { kind: 'events' } : { kind: 'not-found' };
    if (pathname === '/__ubichill/reconfigure')
        return method === 'POST' ? { kind: 'reconfigure' } : { kind: 'not-found' };
    if (segments[0] === '__ubichill' && segments[1] === 'g') {
        if (method !== 'GET') return { kind: 'not-found' };
        const buildId = segments[2] ?? '';
        if (!BUILD_ID.test(buildId)) return { kind: 'not-found' };
        if (segments.length === 4 && segments[3] === 'lock.json') return { kind: 'lock', buildId };
        const [, , , mods, modId = '', versionDir = '', ...rest] = segments;
        const version = versionDir.startsWith('v') ? versionDir.slice(1) : '';
        const file = safeRelativePath(rest);
        if (mods !== 'mods' || !MOD_ID.test(modId) || !VERSION.test(version) || file === null)
            return { kind: 'not-found' };
        return { kind: 'mod-file', buildId, modId, version, file };
    }
    if (segments[0] === '__ubichill' && segments[1] === 'world') {
        const [, , generation = '', dir = '', ...rest] = segments;
        const file = worldAssetPath(rest);
        if ((method !== 'GET' && method !== 'HEAD') || !BUILD_ID.test(generation) || !dir.endsWith('.assets'))
            return { kind: 'not-found' };
        return file === null ? { kind: 'not-found' } : { kind: 'world-asset', dir, file };
    }
    if (segments[0] === '__ubichill') return { kind: 'not-found' };
    if (pathname.startsWith('/realtime/v1/')) return { kind: 'realtime' };
    if (
        segments[0] === 'assets' ||
        (segments.length === 1 && extname(segments[0] ?? '') !== '' && segments[0] !== 'world.html')
    ) {
        if (method !== 'GET' && method !== 'HEAD') return { kind: 'not-found' };
        const file = safeRelativePath(segments);
        return file === null ? { kind: 'not-found' } : { kind: 'asset', file };
    }
    return method === 'GET' || method === 'HEAD' ? { kind: 'page' } : { kind: 'not-found' };
}

const CONTENT_TYPES: Record<string, string> = {
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.wasm': 'application/wasm',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.svg': 'image/svg+xml',
    '.webp': 'image/webp',
    '.avif': 'image/avif',
    '.ico': 'image/x-icon',
    '.txt': 'text/plain; charset=utf-8',
    '.map': 'application/json; charset=utf-8',
    '.woff2': 'font/woff2',
    '.mp3': 'audio/mpeg',
    '.ogg': 'audio/ogg',
    '.mp4': 'video/mp4',
    '.webm': 'video/webm',
};

export const contentTypeOf = (file: string): string =>
    CONTENT_TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream';

export type ByteRange = { start: number; end: number };

/**
 * `Range: bytes=<始め>-<終わり>` の範囲（動画のシーク。Safari は範囲に答えないサーバーの動画を再生しない）。
 * 無い・読めない形・複数の範囲は null（全体を返す）。ファイルの外を指すなら 'unsatisfiable'（416）。
 */
export function parseByteRange(header: string | undefined, size: number): ByteRange | 'unsatisfiable' | null {
    const match = header === undefined ? null : /^bytes=(\d*)-(\d*)$/.exec(header.trim());
    const [, from = '', to = ''] = match ?? [];
    // 終わりが始めより前の範囲は書き間違い（範囲を無視して全体を返す）
    if (!match || (from === '' && to === '') || (from !== '' && to !== '' && Number(to) < Number(from))) return null;
    if (from === '') {
        // `bytes=-N` は最後の N バイト
        const suffix = Number(to);
        return suffix === 0 || size === 0 ? 'unsatisfiable' : { start: Math.max(0, size - suffix), end: size - 1 };
    }
    const start = Number(from);
    return start >= size ? 'unsatisfiable' : { start, end: to === '' ? size - 1 : Math.min(Number(to), size - 1) };
}

/** `world.html` に dev の印を差し込む（`world.html` はこれを見て dev サーバーの世代を購読する）。 */
export const DEV_META = '<meta name="ubichill-dev" content="1">';

export function withDevMeta(html: string): string {
    return html.includes(DEV_META) ? html : html.replace(/<head>/i, `<head>\n    ${DEV_META}`);
}
