import type { Instance } from '@ubichill/shared';
import { remixSourceOf } from './remix';

export { localWorldPagePath, worldPagePath } from '@ubichill/shared';

/**
 * インスタンスのワールドを指す URL（お気に入り・新しいインスタンス作成のキー）。
 * 外部ワールドは id だけでは自サーバーで解決できないので、取得元の URL を優先する。
 */
export function instanceWorldRef(world: Pick<Instance['world'], 'id' | 'source'>): string {
    return world.source?.url ?? world.id;
}

/**
 * 一覧から来たワールドに短い共有ページ（`/@handle/name`）があるか、問い合わせる必要があるか。
 * 一覧の項目には付いていないので外部のワールドは問い合わせる。ただし作者を確かめられないと分かっている
 * （署名なし・作者なし）ものは付かないので省く。確認の結果を持たない項目（一部の一覧）は問い合わせる。
 */
export function needsSharePathLookup(world: {
    url?: string;
    source?: { kind: string };
    sharePath?: string;
    identity?: { status: string; author?: string };
}): world is { url: string } {
    const authorUnknowable = !!world.identity && !(world.identity.status === 'verified' && world.identity.author);
    return !world.sharePath && !!world.url && world.source?.kind !== 'local' && !authorUnknowable;
}

/** ワールドのコピーを、新しいワールドとして編集画面で開く道（元のワールドの URL から読む）。 */
export const worldCopyPath = (sourceUrl: string): string => `/worlds/new?from=${encodeURIComponent(sourceUrl)}`;

export const worldEditPath = (id: string): string => `/world/${encodeURIComponent(id)}/edit`;

/** 作者用の「編集」。外部の公開先には書き戻せないので、リミックスを選ぶ。 */
export function worldEditTarget(world: { id: string; displayName?: string; source?: { kind: string; url: string } }) {
    if (!world.source || world.source.kind === 'local') {
        return { copy: false, path: worldEditPath(world.id) } as const;
    }
    return {
        copy: true,
        source: remixSourceOf({ id: world.id, displayName: world.displayName ?? world.id, source: world.source }),
    } as const;
}

/** 看板を押した人が本体で編集できる作者なら直接開く。YAML の自己申告や外部 ID では判断しない。 */
export function worldButtonTarget(
    world: Pick<Instance['world'], 'id' | 'displayName' | 'authorId' | 'source'>,
    viewerId: string | null,
) {
    if (viewerId && world.authorId === viewerId) return worldEditTarget(world);
    if (!world.source?.url) return null;
    return { copy: true, source: remixSourceOf({ ...world, source: world.source }) } as const;
}
