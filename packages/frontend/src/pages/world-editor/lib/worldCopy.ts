import {
    type ModLock,
    type RemixSource,
    type ResolvedWorld,
    resolveWorldAssets,
    toRawGitHubUrl,
    type WorldDefinition,
    WorldDefinitionSchema,
} from '@ubichill/shared';
import yaml from 'yaml';
import { publicRemixSource, remixDisplayName, remixSourceOf } from '../../../lib/worlds/remix';

/**
 * ワールドのコピー（このサーバーの新しいワールド）。名前は新しく付け、版は 1.0.0 から始める。
 * 作者の表示（metadata.author）は持ち込まない（保存したアカウントの作品になる）。
 * リミックス元は直接コピーしたワールドに差し替える。祖先の履歴をすべて複製しない。
 * mod は元のワールドの lock の版のまま始める（保存のときに足りない分だけ固定し直す）。
 */
export function worldCopy(
    source: WorldDefinition,
    name: string,
    remixOf: RemixSource,
    lock: ModLock | undefined,
    existingNames: readonly string[] = [],
): WorldDefinition {
    const { author: _author, ...metadata } = source.metadata;
    const { lock: _lock, ...spec } = source.spec;
    return {
        ...source,
        metadata: { ...metadata, name, version: '1.0.0', remixOf: publicRemixSource(remixOf) },
        spec: { ...spec, displayName: remixDisplayName(spec.displayName, existingNames), ...(lock ? { lock } : {}) },
    };
}

export interface WorldCopyDeps {
    /** サーバーで解決したワールド（YAML の取得元と、作者の署名を確かめた lock）。 */
    resolve: (url: string) => Promise<Pick<ResolvedWorld, 'id' | 'displayName' | 'source' | 'lock'>>;
    fetchText: (url: string) => Promise<string>;
    newName: () => string;
    existingNames: () => Promise<string[]>;
}

/**
 * ワールドを読み、コピーにする。YAML がワールドの形でなければ失敗する。
 * YAML はサーバーと同じ規則で読む（GitHub の blob の URL は raw の URL から）。
 * ワールドに含めた素材は、元のワールドの隣（<名前>.assets/）の URL にする（コピーはこのサーバーの別の URL になり、
 * 素材の中身はこのサーバーに無いため）。spec.assets は定義の側で外れる。
 */
export async function loadWorldCopy(url: string, deps: WorldCopyDeps): Promise<WorldDefinition> {
    const [world, names] = await Promise.all([deps.resolve(url), deps.existingNames()]);
    const parsed = WorldDefinitionSchema.safeParse(yaml.parse(await deps.fetchText(toRawGitHubUrl(world.source.url))));
    if (!parsed.success) throw new Error('ワールドの YAML を読めません');
    const pinned = resolveWorldAssets(parsed.data, world.source.url);
    return worldCopy(pinned, deps.newName(), remixSourceOf(world), world.lock, names);
}
