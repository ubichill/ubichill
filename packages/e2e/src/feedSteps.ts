import type { ApiDeps, ApiSmokeContext } from './apiContext.ts';
import { expectStatus, isRecord, jsonOf, preview, requestRaw } from './http.ts';
import type { Step } from './steps.ts';

/** にぎわっているインスタンスの 1 件が、決まった形か（公開の情報だけを持つ）。問題があれば説明、無ければ null */
export function livelyItemProblem(item: unknown): string | null {
    if (!isRecord(item)) return 'オブジェクトではありません';
    for (const key of ['id', 'worldId', 'worldName'] as const) {
        if (typeof item[key] !== 'string' || item[key] === '') return `${key} がありません`;
    }
    if (typeof item.people !== 'number' || item.people < 2) return `people が 2 人以上ではありません（${item.people}）`;
    if (typeof item.capacity !== 'number' || item.capacity <= item.people) return 'capacity が people 以下です';
    if (item.thumbnail !== undefined && typeof item.thumbnail !== 'string') return 'thumbnail が文字列ではありません';
    const extra = Object.keys(item).filter(
        (key) => !['id', 'worldId', 'worldName', 'thumbnail', 'people', 'capacity'].includes(key),
    );
    return extra.length > 0 ? `決まっていない項目があります（${extra.join(', ')}）` : null;
}

/**
 * フィード（`GET /api/v1/feeds/<名前>`）。にぎわっているインスタンスがログインしなくても読め、cache の頭が付き、
 * 1 件ずつが決まった形で件数を守ること、知らないフィードが 404 なことを確かめる。
 * preview の公式ワールドは署名しないので、スモークのインスタンスはフィードに出ない（並べ方は単体テストで確かめる）。
 */
export function feedSteps({ fetchFn, target }: ApiDeps): Step<ApiSmokeContext>[] {
    return [
        {
            name: 'フィード: にぎわっているインスタンスを、ログインせずに読める',
            run: async (context) => {
                const response = expectStatus(
                    await requestRaw(fetchFn, target, '/api/v1/feeds/instances.lively?limit=3'),
                    200,
                    'にぎわっているインスタンス',
                );
                const cache = response.headers.get('cache-control') ?? '';
                if (!cache.includes('max-age')) throw new Error(`cache の頭がありません（${cache || 'なし'}）`);
                const body = jsonOf(response);
                if (!isRecord(body) || !Array.isArray(body.items))
                    throw new Error(`items がありません: ${preview(body)}`);
                if (body.items.length > 3) throw new Error(`件数（3）を超えて返しました（${body.items.length}）`);
                const problems = body.items.flatMap((item, i) => {
                    const problem = livelyItemProblem(item);
                    return problem ? [`${i} 件目: ${problem}`] : [];
                });
                if (problems.length > 0) throw new Error(problems.join(' / '));
                return context;
            },
        },
        {
            name: 'フィード: 知らないフィードは 404',
            run: async (context) => {
                expectStatus(
                    await requestRaw(fetchFn, target, '/api/v1/feeds/instances.secret'),
                    404,
                    '知らないフィード',
                );
                return context;
            },
        },
    ];
}
