import { describe, expect, it } from 'vitest';
import { buildLinks, type Link, litLinks, type Point, proximity } from './constellation';
import { createRandom } from './random';

const randomPoints = (count: number, seed: number): Point[] => {
    const random = createRandom(seed);
    return Array.from({ length: count }, () => ({ x: random() * 1200, y: random() * 800 }));
};

/** 格子を使わずに全部の組を見る、遅いけれど確かな答え。 */
function bruteForce(points: readonly Point[], maxLength: number, perPoint: number): Set<string> {
    const ids = new Set<string>();
    points.forEach((p, i) => {
        points
            .map((q, j) => ({ j, d: Math.hypot(q.x - p.x, q.y - p.y) }))
            .filter(({ j, d }) => j !== i && d <= maxLength)
            .sort((a, b) => a.d - b.d || a.j - b.j)
            .slice(0, perPoint)
            .forEach(({ j }) => {
                ids.add(i < j ? `${i}-${j}` : `${j}-${i}`);
            });
    });
    return ids;
}

const idsOf = (links: readonly Link[]) => new Set(links.map(([a, b]) => `${a}-${b}`));

describe('buildLinks', () => {
    it('格子で探しても、全部の組を見たときと同じ線になる（格子の境目の点を落とさない）', () => {
        for (const seed of [1, 2, 3]) {
            const points = randomPoints(300, seed);
            expect(idsOf(buildLinks(points, 90, 2))).toEqual(bruteForce(points, 90, 2));
        }
    });

    it('自分とはつながず、同じ線は 1 本、長さは上限まで', () => {
        const points = randomPoints(200, 9);
        const links = buildLinks(points, 80);
        expect(new Set(links.map(([a, b]) => `${a}-${b}`)).size).toBe(links.length);
        for (const [a, b] of links) {
            expect(a).toBeLessThan(b);
            const pa = points[a] as Point;
            const pb = points[b] as Point;
            expect(Math.hypot(pa.x - pb.x, pa.y - pb.y)).toBeLessThanOrEqual(80);
        }
    });

    it('負の座標・重なった点でも動く。点が 1 つ以下や長さ 0 なら線は無い', () => {
        const points = [
            { x: -10, y: -10 },
            { x: -10, y: -10 },
            { x: -60, y: -10 },
        ];
        expect(buildLinks(points, 60)).toEqual([
            [0, 1],
            [0, 2],
            [1, 2],
        ]);
        expect(buildLinks([{ x: 0, y: 0 }], 60)).toEqual([]);
        expect(buildLinks(points, 0)).toEqual([]);
    });
});

describe('proximity', () => {
    it('近いほど 1、半径で 0、途中で増えない', () => {
        expect(proximity(0, 100)).toBe(1);
        expect(proximity(100, 100)).toBe(0);
        expect(proximity(500, 100)).toBe(0);
        const values = Array.from({ length: 101 }, (_, d) => proximity(d, 100));
        expect(values.every((v, i) => i === 0 || v <= (values[i - 1] ?? 1))).toBe(true);
        expect(proximity(Number.NaN, 100)).toBe(0);
        expect(proximity(10, 0)).toBe(0);
    });
});

describe('litLinks', () => {
    const points = [
        { x: 100, y: 100 },
        { x: 130, y: 100 },
        { x: 900, y: 700 },
        { x: 930, y: 700 },
    ];
    const links: Link[] = [
        [0, 1],
        [2, 3],
        [1, 99],
    ];

    it('カーソルの近くの線だけを濃さ付きで返し、無い星への線は捨てる', () => {
        const lit = litLinks(points, links, { x: 115, y: 100 }, 150, { x: 0, y: 0 });
        expect(lit).toEqual([{ a: 0, b: 1, strength: 1 }]);
    });

    it('視差でずれた後の位置で測る', () => {
        const lit = litLinks(points, links, { x: 115, y: 100 }, 150, { x: -785, y: -600 });
        expect(lit.map((l) => [l.a, l.b])).toEqual([[2, 3]]);
    });
});
