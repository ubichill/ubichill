/**
 * カーソルの近くの星を星座の線でつなぐ（純粋）。つなぎ方は星の配置から 1 回だけ決め（毎フレーム組み直すと線がちらつく）、
 * 毎フレームはカーソルからの距離で濃さだけ変える。
 */

export interface Point {
    readonly x: number;
    readonly y: number;
}

/** つなぐ 2 つの星（`points` の添え字）。 */
export type Link = readonly [number, number];

/**
 * それぞれの点を近い順に `perPoint` 個まで、`maxLength` より近いものとつなぐ。同じ線は 1 本にする。
 * 星が多いと O(n²) になるので、格子に分けて近くだけを見る。
 */
export function buildLinks(points: readonly Point[], maxLength: number, perPoint = 2): Link[] {
    if (!(maxLength > 0) || points.length < 2) return [];
    const cell = maxLength;
    const key = (cx: number, cy: number) => `${cx},${cy}`;
    const grid = new Map<string, number[]>();
    points.forEach((p, i) => {
        const k = key(Math.floor(p.x / cell), Math.floor(p.y / cell));
        const bucket = grid.get(k);
        if (bucket) bucket.push(i);
        else grid.set(k, [i]);
    });
    const seen = new Set<string>();
    return points.flatMap((p, i) => {
        const cx = Math.floor(p.x / cell);
        const cy = Math.floor(p.y / cell);
        const near = [-1, 0, 1]
            .flatMap((dx) => [-1, 0, 1].flatMap((dy) => grid.get(key(cx + dx, cy + dy)) ?? []))
            .filter((j) => j !== i)
            .map((j) => ({ j, d: Math.hypot((points[j]?.x ?? 0) - p.x, (points[j]?.y ?? 0) - p.y) }))
            .filter(({ d }) => d <= maxLength)
            .sort((a, b) => a.d - b.d || a.j - b.j)
            .slice(0, perPoint);
        return near.flatMap(({ j }): Link[] => {
            const link: Link = i < j ? [i, j] : [j, i];
            const id = `${link[0]}-${link[1]}`;
            if (seen.has(id)) return [];
            seen.add(id);
            return [link];
        });
    });
}

/** カーソルからの距離の濃さ（近いほど 1、`radius` で 0）。 */
export function proximity(distance: number, radius: number): number {
    if (!(radius > 0) || !(distance >= 0)) return 0;
    const t = Math.min(1, Math.max(0, (distance - radius * 0.3) / (radius * 0.7)));
    return 1 - t * t * (3 - 2 * t);
}

export interface LitLink {
    readonly a: number;
    readonly b: number;
    readonly strength: number;
}

/** 今のカーソルで見える線。線の濃さは、遠い方の端の距離で決める（線の途中で途切れて見えないように）。 */
export function litLinks(
    points: readonly Point[],
    links: readonly Link[],
    cursor: Point,
    radius: number,
    offset: Point,
): LitLink[] {
    return links.flatMap(([a, b]) => {
        const pa = points[a];
        const pb = points[b];
        if (!pa || !pb) return [];
        const da = Math.hypot(pa.x + offset.x - cursor.x, pa.y + offset.y - cursor.y);
        const db = Math.hypot(pb.x + offset.x - cursor.x, pb.y + offset.y - cursor.y);
        const strength = proximity(Math.max(da, db), radius);
        return strength > 0.01 ? [{ a, b, strength }] : [];
    });
}
