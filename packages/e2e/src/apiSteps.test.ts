import { describe, expect, it } from 'vitest';
import { type SmokeAccount, smokeAccount } from './account.ts';
import { adminSteps, OFFICIAL_SKIP_REASON } from './adminSteps.ts';
import type { ApiSmokeContext } from './apiContext.ts';
import { driveWorldSteps, homeAssetSteps } from './assetSteps.ts';
import type { Fetch } from './http.ts';
import { sha256Base64Url } from './media.ts';
import { runSteps, type Step } from './steps.ts';
import type { SmokeTarget } from './target.ts';

const target: SmokeTarget = { origin: 'https://pr-1.example', apiOrigin: 'https://pr-1.example' };

type Handler = (init: RequestInit) => Response;

/** 「メソッド パス」ごとに応答を決める fetch。呼ばれた順を残す（無い経路は 404） */
function fakeFetch(routes: Readonly<Record<string, Handler>>) {
    const calls: string[] = [];
    const fetchFn: Fetch = async (input, init = {}) => {
        const url = new URL(input instanceof Request ? input.url : input.toString());
        const key = `${init.method ?? 'GET'} ${url.pathname}`;
        calls.push(key);
        const handler = routes[key];
        return handler ? handler(init) : Response.json({ error: 'Not found' }, { status: 404 });
    };
    return { fetchFn, calls };
}

function contextWithSession(): ApiSmokeContext {
    const account = smokeAccount('t1', 'a');
    return {
        alice: { account, session: { account, cookie: 'session=alice' } },
        bob: { account: smokeAccount('t1', 'b') },
    };
}

const official: SmokeAccount = {
    email: 'ubichill@ubichill.com',
    password: 'secret',
    displayName: 'Ubichill',
    handle: 'ubichill',
};

const signedIn: Handler = () =>
    new Response('{"token":"x"}', {
        status: 200,
        headers: { 'content-type': 'application/json', 'set-cookie': 'session=admin; Path=/; HttpOnly' },
    });

describe('adminSteps', () => {
    it('公式アカウントのパスワードが無ければ、管理者で読む段を理由付きで飛ばす（全体は通る）', async () => {
        const { fetchFn, calls } = fakeFetch({
            'GET /api/v1/admin/server-info': () => Response.json({ error: 'Forbidden' }, { status: 403 }),
        });
        const outcome = await runSteps(adminSteps({ fetchFn, target }, undefined), contextWithSession());
        expect(outcome.passed).toBe(true);
        expect(outcome.results.map((result) => result.status)).toEqual(['passed', 'skipped']);
        expect(outcome.results[1]?.reason).toBe(OFFICIAL_SKIP_REASON);
        expect(OFFICIAL_SKIP_REASON).toContain('PREVIEW_OFFICIAL_ACCOUNT_PASSWORD');
        expect(calls).toEqual(['GET /api/v1/admin/server-info']);
    });

    it('一般のアカウントが管理者の API を読めてしまったら落とす', async () => {
        const { fetchFn } = fakeFetch({ 'GET /api/v1/admin/server-info': () => Response.json({ info: {} }) });
        const outcome = await runSteps(adminSteps({ fetchFn, target }, undefined), contextWithSession());
        expect(outcome.results[0]?.error).toContain('200 を返しました（403 のはず）');
    });

    it('管理者の API が読めなくても、公式アカウントのログインは閉じる', async () => {
        const { fetchFn, calls } = fakeFetch({
            'POST /api/auth/sign-in/email': signedIn,
            'GET /api/v1/admin/server-info': (init) => {
                const cookie = new Headers(init.headers).get('cookie');
                return cookie === 'session=admin'
                    ? Response.json({ error: 'boom' }, { status: 500 })
                    : Response.json({ error: 'Forbidden' }, { status: 403 });
            },
            'POST /api/auth/sign-out': () => Response.json({ success: true }),
        });
        const [, step] = adminSteps({ fetchFn, target }, official) as [Step<ApiSmokeContext>, Step<ApiSmokeContext>];
        await expect(step.run(contextWithSession())).rejects.toThrow('500');
        expect(calls).toEqual([
            'POST /api/auth/sign-in/email',
            'GET /api/v1/admin/server-info',
            'POST /api/auth/sign-out',
        ]);
    });

    it('管理者の API がサーバーの情報を返せば通る', async () => {
        const { fetchFn } = fakeFetch({
            'POST /api/auth/sign-in/email': signedIn,
            'GET /api/v1/admin/server-info': () => Response.json({ info: { name: 'x' }, updatedAt: null }),
            'POST /api/auth/sign-out': () => Response.json({ success: true }),
        });
        const [, step] = adminSteps({ fetchFn, target }, official) as [Step<ApiSmokeContext>, Step<ApiSmokeContext>];
        await expect(step.run(contextWithSession())).resolves.toBeDefined();
    });

    it('二段階認証が掛かっていれば、その理由で落とす（Secret の誤りと見分ける）', async () => {
        const { fetchFn, calls } = fakeFetch({
            'POST /api/auth/sign-in/email': () =>
                new Response('{"twoFactorRequired":true}', {
                    status: 200,
                    headers: { 'set-cookie': 'two_factor_challenge=x; Path=/' },
                }),
        });
        const [, step] = adminSteps({ fetchFn, target }, official) as [Step<ApiSmokeContext>, Step<ApiSmokeContext>];
        await expect(step.run(contextWithSession())).rejects.toThrow('二段階認証');
        expect(calls).not.toContain('GET /api/v1/admin/server-info');
    });

    it('パスワードが違えば、Secret を確かめるよう言う', async () => {
        const { fetchFn } = fakeFetch({
            'POST /api/auth/sign-in/email': () => Response.json({ message: 'Invalid' }, { status: 401 }),
        });
        const [, step] = adminSteps({ fetchFn, target }, official) as [Step<ApiSmokeContext>, Step<ApiSmokeContext>];
        await expect(step.run(contextWithSession())).rejects.toThrow('OFFICIAL_ACCOUNT_PASSWORD が合っているか');
    });
});

describe('homeAssetSteps', () => {
    const worldUrl = 'https://pr-1.example/api/v1/authors/ubichill/worlds/default.yaml';
    const base = '/api/v1/authors/ubichill/worlds/default.assets/';
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>');
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    const v = (bytes: Uint8Array) => sha256Base64Url(bytes).slice(0, 16);
    const media =
        (bytes: Uint8Array<ArrayBuffer>, type: string, csp = "default-src 'none'; sandbox"): Handler =>
        () =>
            new Response(bytes, {
                status: 200,
                headers: { 'content-type': type, 'x-content-type-options': 'nosniff', 'content-security-policy': csp },
            });
    const home =
        (overrides: Record<string, unknown> = {}) =>
        () =>
            Response.json({
                url: worldUrl,
                thumbnail: `https://pr-1.example${base}thumbnail.png?v=${v(png)}`,
                environment: {},
                initialEntities: [
                    {
                        id: 'hill',
                        components: [
                            { type: 'core:image', data: { src: `https://pr-1.example${base}hill.svg?v=${v(svg)}` } },
                        ],
                        children: [],
                    },
                ],
                ...overrides,
            });
    const routes = (extra: Record<string, Handler> = {}) => ({
        'GET /api/v1/worlds/default': home(),
        [`GET ${base}thumbnail.png`]: media(png, 'image/png'),
        [`GET ${base}hill.svg`]: media(svg, 'image/svg+xml; charset=utf-8'),
        ...extra,
    });
    const run = (fetchFn: Fetch) => runSteps(homeAssetSteps({ fetchFn, target }), contextWithSession());

    it('含めた素材が形式どおり・sandbox 付き・?v= と同じ中身で返り、宣言の無いパスが 404 なら通る', async () => {
        const { fetchFn, calls } = fakeFetch(routes());
        const outcome = await run(fetchFn);
        expect(outcome.results[0]).toMatchObject({ status: 'passed' });
        expect(calls).toContain(`GET ${base}smoke-undeclared.svg`);
    });

    it('CDN に古い SVG が残っていれば、どのファイルかを添えて落とす', async () => {
        const stale = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><g/></svg>');
        const { fetchFn } = fakeFetch(routes({ [`GET ${base}hill.svg`]: media(stale, 'image/svg+xml') }));
        const error = (await run(fetchFn)).results[0]?.error ?? '';
        expect(error).toContain('hill.svg: 中身のハッシュ');
        expect(error).not.toContain('thumbnail.png');
    });

    it('SVG に sandbox が無ければ落とす（スクリプトを動かせてしまう）', async () => {
        const { fetchFn } = fakeFetch(
            routes({ [`GET ${base}hill.svg`]: media(svg, 'image/svg+xml', "default-src 'self'") }),
        );
        expect((await run(fetchFn)).results[0]?.error).toContain(
            'hill.svg: Content-Security-Policy に sandbox がありません',
        );
    });

    it('素材を含める前の版（絵が外の URL）なら、そう読める文で落とす', async () => {
        const { fetchFn } = fakeFetch(
            routes({
                'GET /api/v1/worlds/default': home({
                    thumbnail: 'https://cdn.example/thumb.png',
                    initialEntities: [],
                }),
            }),
        );
        expect((await run(fetchFn)).results[0]?.error).toContain('前の版かもしれません');
    });

    it('一部の絵だけが外を指していても落とす', async () => {
        const { fetchFn } = fakeFetch(
            routes({ 'GET /api/v1/worlds/default': home({ thumbnail: 'https://cdn.example/thumb.png' }) }),
        );
        expect((await run(fetchFn)).results[0]?.error).toContain('外を指すもの');
    });

    it('?v= の無い素材の URL は落とす（CDN に古い絵が残る）', async () => {
        const { fetchFn } = fakeFetch(
            routes({ 'GET /api/v1/worlds/default': home({ thumbnail: `https://pr-1.example${base}thumbnail.png` }) }),
        );
        expect((await run(fetchFn)).results[0]?.error).toContain('thumbnail.png: URL の ?v= が 16 文字ではありません');
    });

    it('宣言の無いパスを配ってしまったら落とす', async () => {
        const { fetchFn } = fakeFetch(routes({ [`GET ${base}smoke-undeclared.svg`]: media(svg, 'image/svg+xml') }));
        expect((await run(fetchFn)).results[0]?.error).toContain('spec.assets に無いパス');
    });
});

describe('driveWorldSteps の後片付け', () => {
    const asset = (hash: string, contentType: string, extension: string) => ({
        hash,
        url: `https://pr-1.example/api/v1/assets/${hash}.${extension}`,
        contentType,
        width: 8,
        height: 8,
        bytes: 10,
    });
    const image = asset('I'.repeat(43), 'image/webp', 'webp');
    const video = asset('V'.repeat(43), 'video/webm', 'webm');
    const cleanupOf = (fetchFn: Fetch) => {
        const cleanup = driveWorldSteps({ fetchFn, target }, 't1').at(-1);
        if (!cleanup?.always) throw new Error('最後の段が後片付けではありません');
        return cleanup;
    };
    const context: ApiSmokeContext = {
        ...contextWithSession(),
        savedWorld: { id: 'w1', name: 'smoke-t1', url: 'https://pr-1.example/api/v1/authors/a/worlds/smoke-t1.yaml' },
        driveImage: image,
        driveVideo: video,
    };

    it('ワールドを消してから素材を消し、文脈から外す', async () => {
        const { fetchFn, calls } = fakeFetch({
            'DELETE /api/v1/worlds/w1': () => new Response(null, { status: 204 }),
            [`DELETE /api/v1/assets/${image.hash}.webp`]: () => new Response(null, { status: 204 }),
            [`DELETE /api/v1/assets/${video.hash}.webm`]: () => new Response(null, { status: 204 }),
        });
        const next = await cleanupOf(fetchFn).run(context);
        expect(calls[0]).toBe('DELETE /api/v1/worlds/w1');
        expect(calls.slice(1).sort()).toEqual(
            [`DELETE /api/v1/assets/${image.hash}.webp`, `DELETE /api/v1/assets/${video.hash}.webm`].sort(),
        );
        expect(next).toMatchObject({ savedWorld: undefined, driveImage: undefined, driveVideo: undefined });
    });

    it('片方の素材を消せなくても、もう片方は消してから落とす', async () => {
        const { fetchFn, calls } = fakeFetch({
            'DELETE /api/v1/worlds/w1': () => new Response(null, { status: 204 }),
            [`DELETE /api/v1/assets/${video.hash}.webm`]: () => new Response(null, { status: 204 }),
        });
        await expect(cleanupOf(fetchFn).run(context)).rejects.toThrow(`${image.hash}.webp が 404`);
        expect(calls).toContain(`DELETE /api/v1/assets/${video.hash}.webm`);
    });

    it('ログインしていなければ何もしない（前の段で落ちた）', async () => {
        const { fetchFn, calls } = fakeFetch({});
        const anonymous: ApiSmokeContext = { ...context, alice: { account: context.alice.account } };
        await cleanupOf(fetchFn).run(anonymous);
        expect(calls).toEqual([]);
    });
});
