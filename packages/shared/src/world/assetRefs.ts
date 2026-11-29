/**
 * ワールドに含めた素材（`spec.assets` と `asset:<パス>` の参照）と、ワールドの形式の版。
 *
 * 素材の中身はワールドの YAML の隣の `<名前>.assets/<パス>` に置く（`.lock.json`・`.sig.json` と同じ並び）。
 * 定義はパスごとのハッシュ（SRI）を持つので、作者の署名が素材の中身まで守る。読む側は、読んだワールドの URL から
 * 素材の URL を決める（作者が別の場所を指せない）。
 */
import { type AssetKind, assetRefPath, CORE_ASSET_FIELDS, isCoreComponentType } from '@ubichill/core-components';
import { OVERLAY_BACKDROP } from '../mod/entities';
import type { InitialEntity, WorldDefinition } from '../schemas/world.schema';
import { worldAssetFileOf } from './assets';
import { toRawGitHubUrl } from './fetchUrl';

export const WORLD_API_VERSIONS = ['ubichill.com/v1alpha1', 'ubichill.com/v1alpha2'] as const;
export type WorldApiVersion = (typeof WORLD_API_VERSIONS)[number];
/** 素材（`spec.assets`）・奥の層（`overlay: backdrop`）を足した版。使うワールドだけこの版で書く（古いサーバーは読まない） */
export const WORLD_API_VERSION_V1ALPHA2: WorldApiVersion = 'ubichill.com/v1alpha2';
export const WORLD_API_VERSION_V1ALPHA1: WorldApiVersion = 'ubichill.com/v1alpha1';

/** 素材のハッシュの書き方（SRI。mod の同梱アセットの assetIntegrity と同じ） */
export const ASSET_INTEGRITY_PATTERN = /^sha256-[A-Za-z0-9+/]{43}=$/;

type SpecWithAssets = Pick<WorldDefinition['spec'], 'thumbnail' | 'environment' | 'initialEntities' | 'assets'>;

/** 定義の中で素材を参照している場所 */
export interface AssetRefUse {
    path: string;
    /** 定義の頭からの場所（検証の問題に使う） */
    at: (string | number)[];
    /** その場所に入れてよい種類 */
    kind: AssetKind;
}

/**
 * 値が参照する素材のパス。前後の空白は除いて読む（core:image の src はスキーマが空白を除いてから確かめるので、
 * ` asset:a.svg` も参照として扱わないと、spec.assets に無いまま検証を通り、URL にもならない）
 */
const refPathOf = (value: unknown): string | null => (typeof value === 'string' ? assetRefPath(value.trim()) : null);

/** 定義の中の素材の参照（サムネイル・背景の画像と動画・本体の部品の画像）をすべて集める */
export function assetRefUses(spec: SpecWithAssets): AssetRefUse[] {
    const use = (value: string | undefined, at: (string | number)[], kind: AssetKind): AssetRefUse[] => {
        const path = refPathOf(value);
        return path === null ? [] : [{ path, at, kind }];
    };
    const env = spec.environment;
    return [
        ...use(spec.thumbnail, ['spec', 'thumbnail'], 'image'),
        ...use(env?.backgroundImage, ['spec', 'environment', 'backgroundImage'], 'image'),
        ...use(env?.backgroundVideo, ['spec', 'environment', 'backgroundVideo'], 'video'),
        ...spec.initialEntities.flatMap((entity, index) => entityUses(entity, ['spec', 'initialEntities', index])),
    ];
}

function entityUses(entity: InitialEntity, at: (string | number)[]): AssetRefUse[] {
    const own = entity.components.flatMap((component, ci) => {
        const fields = isCoreComponentType(component.type) ? CORE_ASSET_FIELDS[component.type] : undefined;
        return Object.entries(fields ?? {}).flatMap(([field, kind]) => {
            const path = refPathOf(component.data[field]);
            return path === null ? [] : [{ path, at: [...at, 'components', ci, 'data', field], kind }];
        });
    });
    return [...own, ...entity.children.flatMap((child, i) => entityUses(child, [...at, 'children', i]))];
}

/** 素材の参照を URL にする。toUrl が null を返したパスは参照のまま残す（エディタで、まだ配られていない素材） */
export function resolveAssetRefs(def: WorldDefinition, toUrl: (path: string) => string | null): WorldDefinition {
    const resolve = (value: string | undefined): string | undefined => {
        const path = refPathOf(value);
        return path === null ? value : (toUrl(path) ?? value);
    };
    const env = def.spec.environment;
    return {
        ...def,
        spec: {
            ...def.spec,
            ...(def.spec.thumbnail ? { thumbnail: resolve(def.spec.thumbnail) } : {}),
            ...(env
                ? {
                      environment: {
                          ...env,
                          ...(env.backgroundImage ? { backgroundImage: resolve(env.backgroundImage) } : {}),
                          ...(env.backgroundVideo ? { backgroundVideo: resolve(env.backgroundVideo) } : {}),
                      },
                  }
                : {}),
            initialEntities: resolveEntityAssetRefs(def.spec.initialEntities, toUrl),
        },
    };
}

/** Entity（子も）の本体の部品の素材の参照だけを URL にする（エディタのプレビューが Entity だけ作り直すときに使う） */
export function resolveEntityAssetRefs(
    entities: readonly InitialEntity[],
    toUrl: (path: string) => string | null,
): InitialEntity[] {
    return entities.map((entity) => ({
        ...entity,
        components: entity.components.map((component) => {
            const fields = isCoreComponentType(component.type) ? CORE_ASSET_FIELDS[component.type] : undefined;
            const resolved = Object.keys(fields ?? {}).flatMap((field) => {
                const path = refPathOf(component.data[field]);
                const url = path === null ? null : toUrl(path);
                return url === null ? [] : [[field, url] as const];
            });
            return resolved.length === 0
                ? component
                : { ...component, data: { ...component.data, ...Object.fromEntries(resolved) } };
        }),
        children: resolveEntityAssetRefs(entity.children, toUrl),
    }));
}

/**
 * ワールドの URL から、素材を置く場所（`<名前>.assets/`）。`.yaml`・`.yml` で終わらない URL はそのまま後ろに付ける。
 * YAML を読むのと同じ URL の隣にする（GitHub の blob の URL は HTML のページなので、raw の URL の隣）。
 */
export function assetBaseOf(worldUrl: string): string {
    const clean = toRawGitHubUrl(worldUrl.split(/[?#]/, 1)[0] ?? worldUrl);
    return `${clean.replace(/\.ya?ml$/i, '')}.assets/`;
}

/** 素材の URL に付ける、中身ごとに変わる印の長さ（cache を分けるだけなので短くてよい） */
const ASSET_VERSION_LENGTH = 16;

/** 素材の URL の `?v=` に入れる、中身ごとに変わる印。sha256 でなければ null（付けない） */
export function assetVersionOf(integrity: string): string | null {
    return driveHashOfIntegrity(integrity)?.slice(0, ASSET_VERSION_LENGTH) ?? null;
}

/**
 * 素材の URL（パスの区切りごとにエンコードする）。ハッシュがあれば中身から作った `?v=`（{@link assetVersionOf}）を付ける。
 * 同じパスの中身が次の版で変わっても URL が変わるので、置き場所や CDN の cache の設定に頼らず古い絵を見せない
 * （Cloudflare は svg・png に、配る側の no-cache を無視して長い cache を付ける）。本体の配る側は `?v=` が今の中身と
 * 違えば配らない（古い中身を新しい URL で cache させない）。
 */
export function assetUrlOf(worldUrl: string, path: string, integrity?: string): string {
    const url = `${assetBaseOf(worldUrl)}${path.split('/').map(encodeURIComponent).join('/')}`;
    const version = integrity === undefined ? null : assetVersionOf(integrity);
    return version === null ? url : `${url}?v=${version}`;
}

/** 定義の中の素材の参照を、ワールドの URL の隣の素材の URL にする（部屋で読むとき・別の URL に移すとき） */
export const resolveWorldAssets = (def: WorldDefinition, worldUrl: string): WorldDefinition =>
    resolveAssetRefs(def, (path) => assetUrlOf(worldUrl, path, def.spec.assets?.[path]));

/** v1alpha2 で足した機能のうち、定義が使っているもの（人に見せる名前） */
export function v1alpha2FeaturesOf(def: Pick<WorldDefinition, 'spec'>): string[] {
    const assets = Object.keys(def.spec.assets ?? {}).length > 0 || assetRefUses(def.spec).length > 0;
    const backdrop = def.spec.initialEntities.some(usesBackdrop);
    return [...(assets ? ['素材（spec.assets）'] : []), ...(backdrop ? ['奥の層（overlay: backdrop）'] : [])];
}

const usesBackdrop = (entity: InitialEntity): boolean =>
    entity.components.some((component) => component.overlay === OVERLAY_BACKDROP) || entity.children.some(usesBackdrop);

/** 書く側が付ける版。新しい機能を使うときだけ新しい版にし、使わないワールドは古いサーバーでも読めるままにする */
export const worldApiVersionFor = (def: Pick<WorldDefinition, 'spec'>): WorldApiVersion =>
    v1alpha2FeaturesOf(def).length > 0 ? WORLD_API_VERSION_V1ALPHA2 : WORLD_API_VERSION_V1ALPHA1;

/**
 * initialEntities を置き換え、使う機能に合う版を付け直す（プレハブを置いた・外したとき）。検証の前に通す
 * （奥の層のプレハブを v1alpha1 のワールドに置くと、版を上げる前の検証で断られる）。
 */
export function withInitialEntities(def: WorldDefinition, initialEntities: InitialEntity[]): WorldDefinition {
    const next = { ...def, spec: { ...def.spec, initialEntities } };
    return { ...next, apiVersion: worldApiVersionFor(next) };
}

/** ドライブのハッシュ（SHA-256 の base64url）を素材のハッシュ（SRI）にする */
export function integrityOfDriveHash(hash: string): string {
    return `sha256-${hash.replace(/-/g, '+').replace(/_/g, '/')}=`;
}

/** 素材のハッシュ（SRI）をドライブのハッシュにする。sha256 でなければ null */
export function driveHashOfIntegrity(integrity: string): string | null {
    if (!ASSET_INTEGRITY_PATTERN.test(integrity)) return null;
    return integrity.slice('sha256-'.length, -1).replace(/\+/g, '-').replace(/\//g, '_');
}

/**
 * このサーバーのドライブの素材を、ワールドに含める（エディタで上げた・選んだ素材）。パスはドライブのファイル名
 * （`<hash>.<webp|mp4|webm>`）で、ハッシュはファイル名から決まる。参照されなくなった素材は外し、版も付け直す。
 * ドライブのファイル名でないパス（手で書いた素材）は、参照されている限りそのまま残す。
 *
 * 変えるものが無ければ同じ値を返す（エディタは編集のたびに通し、YAML の違いで未保存かを決める）。今ある素材の並びと
 * spec の中の `assets` の位置は保ち、新しく参照した素材だけを後ろに足す（読み込んだだけで YAML を変えない）。
 */
export function withDriveAssets(def: WorldDefinition): WorldDefinition {
    const current = def.spec.assets ?? {};
    const listed = Object.keys(current);
    const referenced = new Set(assetRefUses(def.spec).map((use) => use.path));
    const paths = new Set([...listed.filter((path) => referenced.has(path)), ...referenced]);
    const entries = [...paths].flatMap((path) => {
        const drive = worldAssetFileOf(path);
        const integrity = drive ? integrityOfDriveHash(drive.hash) : current[path];
        return integrity ? [[path, integrity] as const] : [];
    });
    const sameAssets =
        entries.length === 0
            ? def.spec.assets === undefined
            : entries.length === listed.length &&
              entries.every(([path, integrity], i) => listed[i] === path && current[path] === integrity);
    const { assets: _assets, ...rest } = def.spec;
    // 今ある `assets` の値を差し替えると位置は変わらず、無かったときだけ後ろに付く
    const spec = sameAssets
        ? def.spec
        : entries.length > 0
          ? { ...def.spec, assets: Object.fromEntries(entries) }
          : rest;
    const apiVersion = worldApiVersionFor({ spec });
    if (spec === def.spec && apiVersion === def.apiVersion) return def;
    return { ...def, apiVersion, spec };
}

/**
 * このサーバーに置く（DB に保存する）ワールドの素材の問題。中身はドライブにあるので、パスはドライブのファイル名で、
 * ハッシュがファイル名と一致していなければならない（このサーバーが配れない素材を書かせない）。
 */
export function hostedAssetProblems(def: Pick<WorldDefinition, 'spec'>): string[] {
    return Object.entries(def.spec.assets ?? {}).flatMap(([path, integrity]) => {
        const drive = worldAssetFileOf(path);
        if (!drive) return [`素材 ${path} はこのサーバーに置けません（エディタで上げた素材だけ含められます）`];
        if (driveHashOfIntegrity(integrity) !== drive.hash) return [`素材 ${path} のハッシュがファイル名と合いません`];
        return [];
    });
}
