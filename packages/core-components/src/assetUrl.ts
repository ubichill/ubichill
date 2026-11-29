import { z } from 'zod';
import { CORE_COMPONENT_TYPES, type CoreComponentType } from './public.js';

const HttpUrl = z.url({ protocol: /^https?$/ });

/** 相対 URL の書き出し。`/`（`//` は除く）・`./`・`../` だけ。`hill.svg` のような裸の名前は、https:// の書き忘れと見分けられないので断る */
const RELATIVE_START = /^(\/(?!\/)|\.\.?\/)/;
/** URL の読み取りが黙って消したり `/` に読み替えたりする文字（制御文字・タブ・改行・`\`）があるか。これで別のサーバーへ抜けさせない */
const hasSlipperyChar = (value: string): boolean =>
    Array.from(value).some((ch) => {
        const code = ch.charCodeAt(0);
        return code < 0x20 || code === 0x7f || ch === '\\';
    });

/**
 * 素材（画像・動画・サムネイル）の URL として書けるか。http(s) の URL か、ワールドの URL を基準にした相対 URL。
 * 相対 URL は、ワールドを置いたサーバーの中だけを指せる。
 */
export function isAssetUrl(value: string): boolean {
    return HttpUrl.safeParse(value).success || isRelativeAssetUrl(value);
}

/**
 * 相対で書いた素材の URL か（{@link isAssetUrl} のうち http(s) でないもの）。
 * `//` で始まらず、URL の読み取りが消したり読み替えたりする文字も無ければ、パスにしかならない（別のサーバーを指せない）。
 */
export function isRelativeAssetUrl(value: string): boolean {
    return RELATIVE_START.test(value) && !hasSlipperyChar(value);
}

/**
 * 相対で書いた素材の URL を、ワールドの URL（base）を基準に http(s) の URL にする。
 * 相対でない値・base が http(s) でない（手元のファイルから作るとき）ときは、そのまま返す。
 */
export function resolveAssetUrl(value: string, base: string): string {
    if (!isRelativeAssetUrl(value)) return value;
    const root = parseUrl(base);
    if (!root || (root.protocol !== 'https:' && root.protocol !== 'http:')) return value;
    const resolved = parseUrl(value, root.href);
    return resolved && resolved.origin === root.origin ? resolved.href : value;
}

interface ParsedUrl {
    readonly href: string;
    readonly origin: string;
    readonly protocol: string;
}

// DOM・Node の型を読まないパッケージなので、実行環境の URL を型だけ書いて使う（shared と同じ書き方）
const parseUrl = (value: string, base?: string): ParsedUrl | null =>
    (globalThis as unknown as { URL: { parse(url: string, base?: string): ParsedUrl | null } }).URL.parse(value, base);

/** 本体の部品の data のうち、素材の URL を入れる項目（ワールドの URL を基準に解決する） */
export const CORE_ASSET_URL_FIELDS: Partial<Record<CoreComponentType, readonly string[]>> = {
    [CORE_COMPONENT_TYPES.image]: ['src'],
};
