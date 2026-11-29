import type { SmokeAccount } from './account.ts';
import type { SmokeTarget } from './target.ts';

export type Fetch = typeof fetch;

export interface Session {
    readonly account: SmokeAccount;
    /** Cookie ヘッダーにそのまま載せる値 */
    readonly cookie: string;
}

interface RequestOptions {
    readonly method?: string;
    /** JSON にして送る本文 */
    readonly body?: unknown;
    /** バイト列のまま送る本文（画像・動画のアップロード）。body より優先する */
    readonly bytes?: { readonly data: Uint8Array<ArrayBuffer>; readonly contentType: string };
    readonly cookie?: string;
    /** 足す・上書きする頭（Range・Accept など） */
    readonly headers?: Readonly<Record<string, string>>;
}

/** 状態を問わずに読んだ応答（2xx 以外を確かめるとき・バイト列を読むとき）。リダイレクトはたどらない */
export interface RawResponse {
    readonly method: string;
    /** 呼んだパス（絶対 URL のこともある）。失敗の文に使う */
    readonly path: string;
    readonly status: number;
    readonly headers: Headers;
    readonly bytes: Uint8Array;
}

/** JSON の API を呼ぶ。2xx 以外は、メソッド・パス・状態・本文の頭を含めて投げる（どこで落ちたか分かるように）。 */
export async function requestJson(fetchFn: Fetch, target: SmokeTarget, path: string, options: RequestOptions = {}) {
    const response = await sendRequest(fetchFn, target, path, options);
    return readJson(response, options.method ?? 'GET', path);
}

/** 状態を問わずに呼んで、本文をバイト列で読む。path は API のパスか絶対 URL */
export async function requestRaw(
    fetchFn: Fetch,
    target: SmokeTarget,
    path: string,
    options: RequestOptions = {},
): Promise<RawResponse> {
    const response = await sendRequest(fetchFn, target, path, options);
    const bytes = new Uint8Array(await response.arrayBuffer());
    return { method: options.method ?? 'GET', path, status: response.status, headers: response.headers, bytes };
}

export function textOf(response: RawResponse): string {
    return new TextDecoder().decode(response.bytes);
}

/** 本文を JSON として読む（JSON でなければ undefined） */
export function jsonOf(response: RawResponse): unknown {
    try {
        return JSON.parse(textOf(response));
    } catch {
        return undefined;
    }
}

/** 期待した状態でなければ、メソッド・パス・状態・本文の頭を含めて投げる */
export function expectStatus(response: RawResponse, expected: number, what: string): RawResponse {
    if (response.status === expected) return response;
    throw new Error(
        `${what}: ${response.method} ${response.path} が ${response.status} を返しました（${expected} のはず）: ${preview(textOf(response))}`,
    );
}

export async function register(fetchFn: Fetch, target: SmokeTarget, account: SmokeAccount): Promise<void> {
    const body = await requestJson(fetchFn, target, '/api/v1/users/register', {
        method: 'POST',
        body: {
            email: account.email,
            password: account.password,
            displayName: account.displayName,
            handle: account.handle,
        },
    });
    if (!isRecord(body) || body.skipVerification !== true) {
        throw new Error(
            `登録が即時に終わりませんでした（SKIP_EMAIL_VERIFICATION が効いていない環境です）: ${preview(body)}`,
        );
    }
}

export async function signIn(fetchFn: Fetch, target: SmokeTarget, account: SmokeAccount): Promise<Session> {
    const response = await sendRequest(fetchFn, target, '/api/auth/sign-in/email', {
        method: 'POST',
        body: { email: account.email, password: account.password },
    });
    const body = await readJson(response, 'POST', '/api/auth/sign-in/email');
    if (isRecord(body) && body.twoFactorRequired === true) {
        throw new Error(`${account.email} は二段階認証が有効で、スモークからはログインできません`);
    }
    const cookie = cookieHeader(response.headers.getSetCookie());
    if (!cookie) throw new Error('ログインの応答に Set-Cookie がありません');
    return { account, cookie };
}

/** ログアウトする（管理者のログインを残さないため）。失敗しても投げない */
export async function signOut(fetchFn: Fetch, target: SmokeTarget, session: Session): Promise<boolean> {
    const response = await sendRequest(fetchFn, target, '/api/auth/sign-out', {
        method: 'POST',
        body: {},
        cookie: session.cookie,
    }).catch(() => undefined);
    await response?.arrayBuffer().catch(() => undefined);
    return response?.ok ?? false;
}

/** Set-Cookie の並びを Cookie ヘッダーの値にする（属性は捨てる）。 */
export function cookieHeader(setCookies: readonly string[]): string {
    return setCookies
        .map((line) => line.split(';')[0]?.trim() ?? '')
        .filter((pair) => pair.includes('='))
        .join('; ');
}

export function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function preview(value: unknown): string {
    const text = typeof value === 'string' ? value : JSON.stringify(value);
    return text.length > 300 ? `${text.slice(0, 300)}...` : text;
}

function sendRequest(
    fetchFn: Fetch,
    { origin, apiOrigin }: SmokeTarget,
    path: string,
    { method = 'GET', body, bytes, cookie, headers: extra = {} }: RequestOptions,
) {
    // better-auth は origin ヘッダーで CSRF を確かめる。ブラウザ以外から呼ぶので自分で付ける
    const contentType = bytes ? bytes.contentType : body !== undefined ? 'application/json' : undefined;
    const headers: Record<string, string> = {
        origin,
        accept: 'application/json',
        ...(contentType ? { 'content-type': contentType } : {}),
        ...(cookie ? { cookie } : {}),
        ...extra,
    };
    return fetchFn(new URL(path, apiOrigin), {
        method,
        headers,
        body: bytes ? bytes.data : body === undefined ? undefined : JSON.stringify(body),
        redirect: 'manual',
        signal: AbortSignal.timeout(15_000),
    });
}

async function readJson(response: Response, method: string, path: string): Promise<unknown> {
    const text = await response.text();
    if (!response.ok) throw new Error(`${method} ${path} が ${response.status} を返しました: ${preview(text)}`);
    if (text === '') return null;
    try {
        return JSON.parse(text);
    } catch {
        throw new Error(`${method} ${path} の応答が JSON ではありません: ${preview(text)}`);
    }
}
