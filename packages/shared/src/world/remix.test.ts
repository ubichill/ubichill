import { describe, expect, it } from 'vitest';
import { RemixSourceSchema } from '../schemas/world.schema';
import { buildRemixTree, sameRemixSource } from './remix';
import { definitionToResolved } from './resolve';

const parent = { url: 'https://a.test/home.yaml', displayName: '家' };
const child = { url: 'https://b.test/home.yaml', displayName: '家' };
const leaf = { url: 'https://c.test/home.yaml', displayName: '家' };

// 3 つの静的ファイルがすべて同じ名前でも、URL と定義だけから辿れる。
const read = (url: string, remixOf?: typeof parent) =>
    definitionToResolved(
        {
            apiVersion: 'ubichill.com/v1alpha1',
            kind: 'World',
            metadata: { name: 'home', version: '1.0.0', remixOf },
            spec: { displayName: '家', initialEntities: [] },
        },
        url,
        { kind: 'url', url },
    );

describe('ワールドの定義からリミックスをたどる', () => {
    it('DB や作者 ID を使わず、別々のサーバーのワールドを親・子・孫にする', () => {
        const a = read(parent.url);
        const b = read(child.url, parent);
        const c = read(leaf.url, child);
        expect(buildRemixTree([c, b, a])).toEqual([
            { roots: [{ world: a, children: [{ world: b, children: [{ world: c, children: [] }] }] }] },
        ]);
        expect(buildRemixTree([c])).toEqual([{ source: child, roots: [{ world: c, children: [] }] }]);
    });
    it('同じサーバー内の改名にだけ ID が効く。移転先の同じ ID や古い URL の別作品にはつながない', () => {
        const first = { ...parent, worldId: 'id1' };
        expect(sameRemixSource(first, { ...first, url: 'https://a.test/renamed.yaml' })).toBe(true);
        expect(sameRemixSource(first, { ...first, url: child.url })).toBe(false);
        expect(sameRemixSource(first, { ...first, worldId: 'id2' })).toBe(false);
        expect(sameRemixSource(first, parent)).toBe(true);
    });
    it.each([
        'javascript:alert(1)',
        'file:///bad',
        'https://name:pass@a.test/w',
        'https://a.test/w?token=abc',
        'https://a.test/w#key',
    ])('公開に使えない URL を受け付けない %s', (url) => {
        expect(RemixSourceSchema.safeParse({ ...parent, url }).success).toBe(false);
    });
});
