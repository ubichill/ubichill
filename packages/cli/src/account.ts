/**
 * 認証と公開のサブコマンド（Node の実体）。手順は authorize.ts / publish.ts、保存は credentials.ts。
 *
 *   ubichill login     [--server=<url>] [--device] [--name=<表示名>] [--no-browser]
 *   ubichill logout    [--server=<url>]
 *   ubichill whoami    [--server=<url>]
 *   ubichill ci create --name=<表示名> [--server=<url>] [--device] [--no-browser]
 *   ubichill publish   <world.yaml>... [--server=<url>] [--out=<dir>] [--no-install] [--mods-dir=<dir>] [--base-url=<url>]
 *   ubichill publish   <mods のビルド出力>... [--server=<url>] [--public-url=<url>]
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { hostname } from 'node:os';
import { join } from 'node:path';
import { generateSigningKeyPkcs8, importSigningKey, loadPackageRelease, webWorldCrypto } from '@ubichill/loader';
import { runInstall } from '@ubichill/loader/install-dependencies';
import { ExternalWorkUrlSchema, ModLockEntrySchema, PublicPackageUrlSchema } from '@ubichill/shared';
import type { Terminal } from '@ubichill/terminal';
import yaml from 'yaml';
import { type AuthorizeDeps, authorize, type HttpResponse, type LoopbackServer } from './authorize.ts';
import {
    CREDENTIALS_ENV,
    type Credential,
    encodeCiCredentials,
    normalizeServer,
    removeCredential,
    resolveCredential,
    saveCredential,
} from './credentials.ts';
import { listDirsOnDisk, modVersionDirs } from './modLayout.ts';
import { assertServerAssets, confirmEnvironment, publish } from './publish.ts';
import { publishMods, type SignedMod } from './publishMods.ts';
import {
    listedModIds,
    normalizePublicUrl,
    registerDeployedMods,
    registerExternalWorks,
    unregisterExternalMods,
} from './registerWorks.ts';
import { assertReleaseUnchanged, checkPublicRelease, fetchRetryingServerErrors } from './release.ts';
import { verifyAllModLocks } from './verify.ts';

export const DEFAULT_SERVER = 'https://ubichill.com';

const argValue = (argv: string[], name: string): string | undefined =>
    argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);

async function requestJson(
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    url: string,
    body?: unknown,
    token?: string,
): Promise<HttpResponse> {
    const res = await fetch(url, {
        method,
        headers: {
            Accept: 'application/json',
            ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const parsed = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { status: res.status, body: parsed };
}

/** ブラウザを開くコマンドと引数。shell を通さずに渡す。 */
export function browserCommand(platform: NodeJS.Platform, url: string): [string, string[]] {
    if (platform === 'darwin') return ['open', [url]];
    // cmd /c start は URL の & をコマンドの区切りとして読む（state が落ち、続きがコマンドとして動く）
    if (platform === 'win32') return ['explorer.exe', [url]];
    return ['xdg-open', [url]];
}

/** ブラウザを開く（開けなければ false。URL は常に表示するので、開けなくても続けられる）。 */
function openBrowser(url: string): Promise<boolean> {
    const [command, args] = browserCommand(process.platform, url);
    return new Promise((resolve) => {
        const child = spawn(command, args, { stdio: 'ignore', detached: true });
        child.on('error', () => resolve(false));
        child.on('spawn', () => {
            child.unref();
            resolve(true);
        });
    });
}

/** 127.0.0.1 の一時ポートで、承認後のリダイレクト（RFC 8252）を待つ。 */
function startLoopback(): Promise<LoopbackServer> {
    return new Promise((resolve, reject) => {
        const waiters: Array<(value: { code: string; state: string | undefined }) => void> = [];
        const server = createServer((req, res) => {
            const url = new URL(req.url ?? '/', 'http://127.0.0.1');
            const code = url.searchParams.get('code');
            if (url.pathname !== '/callback' || !code) {
                res.writeHead(404).end();
                return;
            }
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(
                '<!doctype html><meta charset="utf-8"><title>ubichill</title><p>承認しました。CLI に戻ってください。このページは閉じてかまいません。</p>',
            );
            for (const waiter of waiters.splice(0)) waiter({ code, state: url.searchParams.get('state') ?? undefined });
        });
        server.on('error', reject);
        server.listen(0, '127.0.0.1', () => {
            const address = server.address();
            if (!address || typeof address === 'string') {
                reject(new Error('待ち受けのポートを開けませんでした'));
                return;
            }
            resolve({
                redirectUri: `http://127.0.0.1:${address.port}/callback`,
                waitForCallback: () => new Promise((done) => waiters.push(done)),
                close: () => server.close(),
            });
        });
    });
}

function authorizeDeps(argv: string[], term: Terminal): AuthorizeDeps {
    const noBrowser = argv.includes('--no-browser') || !!process.env.CI;
    return {
        post: (url, body) => requestJson('POST', url, body),
        generateKey: async () => {
            const pkcs8 = await generateSigningKeyPkcs8();
            return { pkcs8, key: await importSigningKey(pkcs8) };
        },
        openBrowser: (url) => (noBrowser ? Promise.resolve(false) : openBrowser(url)),
        startLoopback,
        sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
        now: Date.now,
        log: term,
    };
}

const serverOf = (argv: string[]) => normalizeServer(argValue(argv, 'server') ?? DEFAULT_SERVER);

export async function runLogin(argv: string[], term: Terminal): Promise<void> {
    const server = serverOf(argv);
    const previous = resolveCredential({ server, env: {} });
    const credential = await authorize(authorizeDeps(argv, term), {
        server,
        kind: 'cli',
        name: argValue(argv, 'name') ?? `ubichill CLI on ${hostname()}`,
        flow: argv.includes('--device') ? 'device' : 'loopback',
    });
    saveCredential(credential);
    // 以前の認証情報の公開環境は取り消す（使われない鍵を残さない）
    if (previous && previous.environmentId !== credential.environmentId) {
        await requestJson('POST', `${server}/api/v1/cli-auth/logout`, {}, previous.token).catch(() => undefined);
    }
    term.success(`@${credential.account} としてログインしました`, server);
    term.next('ubichill publish <world.yaml> で公開できます');
}

export async function runCiCreate(argv: string[], term: Terminal): Promise<void> {
    const name = argValue(argv, 'name');
    if (!name) throw new Error('--name=<表示名>（例: "GitHub Actions: owner/repo"）を指定してください');
    const credential = await authorize(authorizeDeps(argv, term), {
        server: serverOf(argv),
        kind: 'ci',
        name,
        flow: argv.includes('--device') ? 'device' : 'loopback',
    });
    term.print();
    term.success(`CI 用の公開環境「${name}」を作りました`, `@${credential.account}`);
    term.next(
        `次の値を CI の Secret（環境変数 ${CREDENTIALS_ENV}）に設定してください。この場限りの表示で、どこにも保存しません`,
    );
    term.print();
    // 写しやすいように、色も記号も付けずにそのまま出す
    term.print(encodeCiCredentials(credential));
    term.print();
    term.warn(
        '漏れたら、設定の「公開」（公開できるブラウザ・CLI・CI）で取り消し、ubichill ci create で作り直してください',
    );
}

function requireCredential(argv: string[]): Credential {
    const credential = resolveCredential({ server: argValue(argv, 'server') });
    if (!credential)
        throw new Error(`ログインしていません。ubichill login（CI は env ${CREDENTIALS_ENV}）で認証してください`);
    return credential;
}

export async function runWhoami(argv: string[], term: Terminal): Promise<void> {
    const credential = requireCredential(argv);
    const me = await requestJson('GET', `${credential.server}/api/v1/users/me`, undefined, credential.token);
    if (me.status !== 200) {
        throw new Error(
            '認証情報が使えません（公開環境が取り消された可能性があります）。ubichill login し直してください',
        );
    }
    term.info(`@${credential.account}`, `${credential.server}  公開環境 ${credential.environmentId}`);
}

export async function runLogout(argv: string[], term: Terminal): Promise<void> {
    if (process.env[CREDENTIALS_ENV])
        throw new Error(`${CREDENTIALS_ENV} の認証情報は CI の Secret から消し、画面で取り消してください`);
    const credential = requireCredential(argv);
    await requestJson('POST', `${credential.server}/api/v1/cli-auth/logout`, {}, credential.token).catch(
        () => undefined,
    );
    removeCredential(credential.server);
    term.success('この端末の公開環境を取り消し、認証情報を消しました', credential.server);
}

const isDirectory = (path: string): boolean => existsSync(path) && statSync(path).isDirectory();

/** package.json の homepage（無ければ undefined）。 */
function homepageOf(dir: string): string | undefined {
    const path = join(dir, 'package.json');
    if (!existsSync(path)) return undefined;
    const { homepage } = JSON.parse(readFileSync(path, 'utf-8')) as { homepage?: unknown };
    return typeof homepage === 'string' && homepage.length > 0 ? homepage : undefined;
}

/** 配布先の一覧に載っている mod ID。どれか 1 つでも一覧（index.json）が無ければ undefined（すべて載せる）。 */
function listedModsOf(modsDirs: readonly string[]): ReadonlySet<string> | undefined {
    const lists = modsDirs.map((dir) => {
        const path = join(dir, 'index.json');
        return existsSync(path) ? listedModIds(JSON.parse(readFileSync(path, 'utf-8')) as unknown) : undefined;
    });
    if (lists.length === 0 || lists.some((list) => list === undefined)) return undefined;
    return new Set(lists.flatMap((list) => [...(list ?? [])]));
}

/**
 * `ubichill publish <world.yaml>...` / `ubichill publish <mods のビルド出力>...`。
 * ディレクトリを渡すと mod の配布物に、world.yaml を渡すとワールドに、同じアカウント・同じ鍵で署名する。
 * CI では `worlds/*.yaml --out=<dir>` のように複数まとめて署名・書き出しできる。
 */
export async function runPublish(argv: string[], term: Terminal): Promise<void> {
    const targets = argv.filter((a) => !a.startsWith('--'));
    const modsDirs = targets.filter(isDirectory);
    const worldPaths = targets.filter((t) => !modsDirs.includes(t));
    if (targets.length === 0) {
        throw new Error(
            'usage: ubichill publish <world.yaml>... [--server=<url>] [--out=<dir>] [--no-install]\n       ubichill publish <mods のビルド出力（例 dist/mods）>... [--server=<url>]',
        );
    }
    const publicUrl = argValue(argv, 'public-url') ?? homepageOf(process.cwd());
    // CI 向け: ユーザーページ・カタログに登録できなければ失敗にする（既定は警告だけで成功）
    const requireRegistration = argv.includes('--require-registration');
    if (requireRegistration && (!publicUrl || (worldPaths.length > 0 && !argValue(argv, 'public-url'))))
        throw new Error('--require-registration には --public-url が要ります');
    const credential = requireCredential(argv);
    const key = await importSigningKey(credential.key);
    const deps = {
        fs: {
            readText: (path: string) => (existsSync(path) ? readFileSync(path, 'utf-8') : undefined),
            writeText: (path: string, text: string) => writeFileSync(path, text, 'utf-8'),
            readBytes: (path: string) =>
                statSync(path, { throwIfNoEntry: false })?.isFile() ? readFileSync(path) : undefined,
            writeBytes: (path: string, bytes: Uint8Array) => writeFileSync(path, bytes),
            mkdir: (path: string) => mkdirSync(path, { recursive: true }),
        },
        request: (method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, body?: unknown) =>
            requestJson(method, `${credential.server}${path}`, body, credential.token),
        key,
        crypto: webWorldCrypto,
        parseYaml: (text: string) => yaml.parse(text) as unknown,
        log: term,
    };
    // 外部ホスト向け・mod はサーバーに何も送らないので、署名の前にサーバーで公開環境とアカウントを確かめる
    const offline = argValue(argv, 'out') !== undefined || modsDirs.length > 0;
    if (offline && (await confirmEnvironment(deps, credential)) === 'unreachable') {
        term.warn(
            `${credential.server} に確認できませんでした（署名は続けます。公開環境が取り消されていないか後で確かめてください）`,
        );
    }
    if (publicUrl) (modsDirs.length ? PublicPackageUrlSchema : ExternalWorkUrlSchema).parse(publicUrl);
    if (publicUrl && modsDirs.length) {
        for (const modsDir of modsDirs)
            for (const target of modVersionDirs(modsDir, listDirsOnDisk)) {
                const entry = ModLockEntrySchema.parse(JSON.parse(readFileSync(join(target.dir, 'lock.json'), 'utf8')));
                await assertReleaseUnchanged(entry, normalizePublicUrl(publicUrl), async (url) => {
                    const response = await fetchRetryingServerErrors(() =>
                        fetch(url, { redirect: 'error', signal: AbortSignal.timeout(8000) }),
                    );
                    if (response.status === 404) return undefined;
                    if (!response.ok) throw new Error(`公開済みの版を確認できません (${response.status})`);
                    const text = await response.text();
                    if (text.length > 1024 * 1024) throw new Error('lock が大きすぎます');
                    return JSON.parse(text);
                });
            }
    }
    const signedMods: SignedMod[] = [];
    for (const modsDir of modsDirs) {
        // 配布するバイト列と一致しない lock には署名しない
        const errors = verifyAllModLocks(modsDir);
        if (errors.length > 0) {
            throw new Error(
                `${modsDir}: lock が配布物と一致しないので署名しません:\n${errors.map((e) => `  - ${e}`).join('\n')}`,
            );
        }
        const signed = await publishMods(
            {
                fs: {
                    readText: deps.fs.readText,
                    writeText: deps.fs.writeText,
                    listDirs: listDirsOnDisk,
                },
                key,
                crypto: webWorldCrypto,
                log: deps.log,
            },
            { modsDir, credential },
        );
        signedMods.push(...signed);
    }
    if (signedMods.length > 0) {
        // 公開先（Host がこの mod を取りに来る基点）。指定が無ければ package.json の homepage（ubichill build の registry と同じ）
        // 公開先は上で検証済み。--check-public は配置後に実行する。
        if (publicUrl) {
            await registerDeployedMods({
                checked: argv.includes('--check-public'),
                signed: signedMods,
                listed: listedModsOf(modsDirs),
                log: term,
                verifyPublic: async (signed) => {
                    await checkPublicRelease(signed.entry, normalizePublicUrl(publicUrl));
                    await loadPackageRelease({
                        author: credential.account,
                        id: signed.entry.id,
                        version: signed.entry.version,
                        baseUrl: normalizePublicUrl(publicUrl),
                    });
                },
                register: (latest) =>
                    registerExternalWorks(
                        deps.request,
                        latest.map(({ entry, signature }) => ({
                            kind: 'mod' as const,
                            url: normalizePublicUrl(publicUrl),
                            entry,
                            signature,
                        })),
                        deps.log,
                        { required: requireRegistration },
                    ),
                unregister: (ids) => unregisterExternalMods(deps.request, normalizePublicUrl(publicUrl), ids, deps.log),
            });
        } else {
            term.next(
                '--public-url=<公開先の URL>（または package.json の homepage）を指定すると、ユーザーページに mod が出ます',
            );
        }
    }
    for (const worldPath of worldPaths) {
        // 本体に置けない素材なら、install で YAML を書き直す前に止める
        if (argValue(argv, 'out') === undefined && existsSync(worldPath))
            assertServerAssets(yaml.parse(readFileSync(worldPath, 'utf-8')));
        if (!argv.includes('--no-install')) {
            // mod と素材のハッシュを固定する（install と同じ）。署名は下でログインしたアカウントで行う
            const passthrough = argv.filter(
                (a) => a.startsWith('--mods-dir=') || a.startsWith('--base-url=') || a === '--accept-capabilities',
            );
            await runInstall([worldPath, ...passthrough], term, { reuseExisting: true });
            if (process.exitCode) throw new Error(`${worldPath}: mod・素材を固定できなかったので公開しません`);
        }
        await publish(deps, {
            worldPath,
            credential,
            outDir: argValue(argv, 'out'),
            publicUrl: argValue(argv, 'public-url'),
            requireRegistration,
        });
    }
}
