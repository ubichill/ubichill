import { CORE_COMPONENT_TYPES, type CoreComponentType } from './public.js';

/**
 * ワールドに含めた素材の参照（`asset:<パス>`）。中身はワールドの YAML の隣の `<名前>.assets/<パス>` に置き、
 * ハッシュは定義の `spec.assets` が固定する（作者の署名が素材の中身まで守る）。
 */
export const ASSET_REF_PREFIX = 'asset:';
export const ASSET_PATH_MAX_LENGTH = 200;

/** 含められる素材の拡張子と形式。拡張子は小文字だけ（同じファイルに書き方を 2 つ作らない） */
export const ASSET_PATH_TYPES = {
    svg: 'image/svg+xml',
    webp: 'image/webp',
    png: 'image/png',
    jpg: 'image/jpeg',
    gif: 'image/gif',
    avif: 'image/avif',
    mp4: 'video/mp4',
    webm: 'video/webm',
} as const;
export type AssetPathType = (typeof ASSET_PATH_TYPES)[keyof typeof ASSET_PATH_TYPES];
export type AssetKind = 'image' | 'video';

const isListedExtension = (value: string): value is keyof typeof ASSET_PATH_TYPES =>
    Object.hasOwn(ASSET_PATH_TYPES, value);

/**
 * `<名前>.assets/` の中のパスとして書けるか。区切りは `/` だけで、`.`・`..`・空の区切りを含まない。
 * `\`・`?`・`#`・`:`・`%`（`%2e%2e` は URL で `..` になる）と制御文字も断る。拡張子は {@link ASSET_PATH_TYPES} のどれか。
 */
export function isAssetPath(path: string): boolean {
    if (path.length === 0 || path.length > ASSET_PATH_MAX_LENGTH || path.startsWith('/')) return false;
    if (/[\\?#:%\s]/.test(path) || Array.from(path).some((ch) => ch.charCodeAt(0) < 0x20 || ch === '\u007f'))
        return false;
    if (!path.split('/').every((segment) => segment !== '' && segment !== '.' && segment !== '..')) return false;
    return assetTypeOf(path) !== null;
}

/** パスの拡張子から決まる形式（含められない拡張子は null） */
export function assetTypeOf(path: string): AssetPathType | null {
    const dot = path.lastIndexOf('.');
    const extension = dot < 0 ? '' : path.slice(dot + 1);
    return isListedExtension(extension) ? ASSET_PATH_TYPES[extension] : null;
}

export function assetKindOf(path: string): AssetKind | null {
    const type = assetTypeOf(path);
    return type === null ? null : type.startsWith('video/') ? 'video' : 'image';
}

/** `asset:<パス>` のパス。参照でない・パスとして書けない値は null */
export function assetRefPath(value: string): string | null {
    if (!value.startsWith(ASSET_REF_PREFIX)) return null;
    const path = value.slice(ASSET_REF_PREFIX.length);
    return isAssetPath(path) ? path : null;
}

export const isAssetRef = (value: string): boolean => assetRefPath(value) !== null;

/** 本体の部品の data のうち、素材を入れる項目と、入れてよい種類 */
export const CORE_ASSET_FIELDS: Partial<Record<CoreComponentType, Readonly<Record<string, AssetKind>>>> = {
    [CORE_COMPONENT_TYPES.image]: { src: 'image' },
    [CORE_COMPONENT_TYPES.video]: { src: 'video' },
};
