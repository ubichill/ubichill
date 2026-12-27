import { buildRemixTree, LIMITS, type RemixSource, sameRemixSource, worldShareUrl } from '@ubichill/shared';
import type { OwnedWorld } from '../profile/profileApi';

/** 名前の変更にはローカル ID で追従する。外部のワールドの ID はサーバーをまたいで重複する。 */
export function remixSourceOf(world: {
    id: string;
    displayName: string;
    source: { kind: string; url: string };
}): RemixSource {
    return {
        url: world.source.url,
        displayName: world.displayName,
        ...(world.source.kind === 'local' ? { worldId: world.id } : {}),
    };
}

/** 共有ページと同じ表記。外部 URL の認証情報やクエリは画面に出さない。 */
export function remixSourceLabel(source: RemixSource): string {
    const url = new URL(worldShareUrl(source.url));
    return url.host + url.pathname;
}

/** 公開する定義には URL の認証情報や一時トークンを含めない。取得自体には完全な URL を使う。 */
export function publicRemixSource(source: RemixSource): RemixSource {
    const url = new URL(source.url);
    return { ...source, url: url.origin + url.pathname };
}

const recentFirst = (a: OwnedWorld, b: OwnedWorld) =>
    (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '') || a.id.localeCompare(b.id);

/** 編集先は必ず自分の一覧から選ぶ。リミックス元の記録がない同名の作品は別枠で、親子関係には使わない。 */
export function remixChoices(source: RemixSource, worlds: readonly OwnedWorld[]) {
    const hosted = worlds.filter((world) => !world.managedBy).sort(recentFirst);
    const origin = publicRemixSource(source);
    return {
        remixes: hosted.filter((world) => world.remixOf && sameRemixSource(world.remixOf, origin)),
        sameName: hosted.filter((world) => !world.remixOf && world.displayName.trim() === source.displayName.trim()),
    };
}

/** リミックスを重ねても接尾辞を重ねない。元と自分の既存の表示名は避ける。 */
export function remixDisplayName(original: string, existing: readonly string[]): string {
    const taken = new Set([original, ...existing].map((name) => name.trim()));
    const base =
        original
            .trim()
            .replace(/（リミックス(?: [0-9]+)?）$/, '')
            .trim() || 'ワールド';
    const candidate = (n: number): string => {
        const suffix = n === 1 ? '（リミックス）' : `（リミックス ${n}）`;
        const prefix = base.slice(0, LIMITS.MAX_STRING_LENGTH - suffix.length).replace(/[\uD800-\uDBFF]$/, '');
        const name = prefix + suffix;
        return taken.has(name) ? candidate(n + 1) : name;
    };
    return candidate(1);
}

/** 自分の作品は同じ配布元が持つ ID を使える。 */
export function remixGroups(hosted: readonly OwnedWorld[]) {
    return buildRemixTree([...hosted].sort(recentFirst), (world) => world.id);
}
