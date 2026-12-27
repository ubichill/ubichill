import { sameOrigin } from '../federation/urls';
import type { RemixSource } from '../schemas/world.schema';

type Reference = Pick<RemixSource, 'url' | 'worldId'>;

/** ID は同じ配布元の中だけで有効。YAML だけを並べたときは取得元の URL でつなぐ。 */
export function sameRemixSource(a: Reference, b: Reference): boolean {
    if (a.worldId && b.worldId) return a.worldId === b.worldId && sameOrigin(a.url, b.url);
    return a.url === b.url;
}

export interface RemixBranch<T> {
    world: T;
    children: RemixBranch<T>[];
}

export interface RemixGroup<T> {
    /** 手元にない親（他の作者・削除済みなど）は参照だけ残す。 */
    source?: RemixSource;
    roots: RemixBranch<T>[];
}

/**
 * URL と定義の metadata.remixOf だけで組める。親を取得しに行かず、与えられた順で各作品を一度ずつ出す。
 * 配布元が改名に追従できる ID を持つときだけ idOf を渡す。YAML の metadata.name は ID に使わない。
 */
export function buildRemixTree<T extends { url?: string; remixOf?: RemixSource }>(
    worlds: readonly T[],
    idOf?: (world: T) => string | undefined,
): RemixGroup<T>[] {
    const children = new Map<T, T[]>();
    const roots: T[] = [];
    for (const world of worlds) {
        const source = world.remixOf;
        const parent =
            source &&
            worlds.find((item) => item.url && sameRemixSource(source, { url: item.url, worldId: idOf?.(item) }));
        if (!parent) {
            roots.push(world);
            continue;
        }
        const siblings = children.get(parent) ?? [];
        siblings.push(world);
        children.set(parent, siblings);
    }

    const seen = new Set<T>();
    const branch = (world: T): RemixBranch<T> => {
        seen.add(world);
        return {
            world,
            children: (children.get(world) ?? []).flatMap((child) => (seen.has(child) ? [] : [branch(child)])),
        };
    };
    const groups: RemixGroup<T>[] = [];
    for (const world of roots) {
        const source = world.remixOf;
        const group = source && groups.find((item) => item.source && sameRemixSource(item.source, source));
        if (group) group.roots.push(branch(world));
        else groups.push({ source, roots: [branch(world)] });
    }
    // 作者が手書きした参照には自己参照や循環もあり得る。根のない作品も一覧から消さない。
    for (const world of worlds) {
        if (!seen.has(world)) groups.push({ roots: [branch(world)] });
    }
    return groups;
}
