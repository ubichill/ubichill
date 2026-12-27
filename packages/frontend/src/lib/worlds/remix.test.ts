import { LIMITS, type RemixSource } from '@ubichill/shared';
import { describe, expect, it } from 'vitest';
import type { OwnedWorld } from '../profile/profileApi';
import { remixChoices, remixDisplayName, remixGroups, remixSourceLabel, remixSourceOf } from './remix';

const home = { url: 'https://host.test/home.yaml', displayName: 'Home', worldId: 'default' };
const owned = (id: string, remixOf?: RemixSource, day = 1): OwnedWorld => ({
    id,
    url: `https://host.test/${id}.yaml`,
    displayName: 'Home',
    description: null,
    thumbnail: null,
    version: '1.0.0',
    capacity: { default: 1, max: 2 },
    updatedAt: `2026-01-0${day}T00:00:00Z`,
    remixOf,
});

describe('リミックス元の表示', () => {
    it('ほかのサーバーに移しても元のホスト名が分かる。認証情報とクエリは出さない', () => {
        expect(remixSourceLabel({ ...home, url: 'https://me.test/api/v1/authors/ubichill/worlds/default.yaml' })).toBe(
            'me.test/@ubichill/default',
        );
        expect(
            remixSourceLabel({ displayName: 'Home', url: 'https://guest:pass@example.org/a.yaml?secret=1#here' }),
        ).toBe('example.org/a.yaml');
    });
});

describe('編集の再開', () => {
    it('公式の Home からは改名したものも新しい順で選べる。以前の同名の作品にはリミックスの印を付けない', () => {
        const old = owned('a', home);
        const recent = { ...owned('b', home, 3), displayName: '作業部屋' };
        const legacy = owned('c');
        expect(remixChoices(home, [old, legacy, recent, { ...owned('default'), managedBy: 'repository' }])).toEqual({
            remixes: [recent, old],
            sameName: [legacy],
        });
    });

    it('改名前の URL を他のワールドが使っても取り違えない', () => {
        const current = owned('a', home);
        const child = owned('b', { ...home, worldId: 'a' });
        const other = owned('c', home);
        expect(
            remixChoices({ ...home, worldId: 'a', url: 'https://host.test/new.yaml' }, [other, current, child]),
        ).toEqual({ remixes: [child], sameName: [] });
    });

    it('同じ名前・ID でも別の配布元の作品は混ぜない', () => {
        const external = remixSourceOf({
            id: 'a',
            displayName: 'Home',
            source: { kind: 'github', url: 'https://git.test/w.yaml' },
        });
        const copy = owned('b', external);
        expect(
            remixChoices(external, [
                owned('a', home),
                copy,
                owned('c', { ...external, url: 'https://other.test/w.yaml' }),
            ]),
        ).toEqual({ remixes: [copy], sameName: [] });
    });
});

describe('リミックスの表示名', () => {
    it('元の名前、重複、接尾辞の繰り返しを避ける', () => {
        expect(remixDisplayName('Home', [])).toBe('Home（リミックス）');
        expect(remixDisplayName('Home（リミックス）', [' Home（リミックス 2） '])).toBe('Home（リミックス 3）');
        expect(remixDisplayName('Home（リミックス 2）', ['Home（リミックス）'])).toBe('Home（リミックス 3）');
    });

    it('上限でサロゲートペアを切らず、末尾の番号を残す', () => {
        const max = LIMITS.MAX_STRING_LENGTH;
        const name = remixDisplayName('𠮷'.repeat(max / 2), []);
        expect(name.length).toBeLessThanOrEqual(max);
        expect(name).toMatch(/^(𠮷)+（リミックス）$/u);
    });
});

describe('自分のワールドのツリー', () => {
    it('同じ元からの分岐と孫、同名の別作品を分け、親を消しても子が残る', () => {
        const a = owned('a', home, 3);
        const b = owned('b', home, 2);
        const c = owned('c', { ...home, worldId: 'a' });
        const d = owned('d');
        expect(remixGroups([d, c, b, a])).toEqual([
            {
                source: home,
                roots: [
                    { world: a, children: [{ world: c, children: [] }] },
                    { world: b, children: [] },
                ],
            },
            { roots: [{ world: d, children: [] }] },
        ]);
        expect(remixGroups([c])).toEqual([{ source: c.remixOf, roots: [{ world: c, children: [] }] }]);
    });

    it('循環も自己参照も、それぞれ一度だけ出す', () => {
        const a = owned('a', { ...home, worldId: 'b' });
        const b = owned('b', { ...home, worldId: 'a' });
        const c = owned('c', { ...home, worldId: 'c' });
        expect(remixGroups([c, b, a])).toEqual([
            { roots: [{ world: a, children: [{ world: b, children: [] }] }] },
            { roots: [{ world: c, children: [] }] },
        ]);
    });
});
