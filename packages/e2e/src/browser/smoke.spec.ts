import { writeFile } from 'node:fs/promises';
import { expect, type Page, test } from '@playwright/test';
import { type SmokeAccount, smokeAccount } from '../account.ts';
import { register } from '../http.ts';
import { gradientPng } from '../media.ts';
import { type ConsoleEntry, fatalConsoleEntries, formatConsole } from './consoleRules.ts';

/**
 * ブラウザのスモーク。src/cli.ts から SMOKE_ORIGIN・SMOKE_RUN_ID・SMOKE_WORLD を渡して走らせる。
 * 紹介のページから登録し（そのままログインする）、ホームの部屋へ自動で入り、同梱 mod（pen）の Worker が動くことを確かめる。
 * パスワードでのログインは、2 つ目の試験（CLI の承認）で確かめる。
 * SMOKE_WORLD が既定のワールドでなければ、ホームをそのワールドに変えて `/` を開き直す（ホームの変更も確かめる）。
 * 既定のワールド（公式の Home）なら、奥の層の星空（sky:starry）と、ワールドに含めた絵（core:image）の読み込み、
 * 看板のリミックスのボタンで Home を作り変え、保存したワールドの続きを開けることも確かめる。
 * 3 つ目の試験は、ワールドのエディタの素材の欄から画像を上げて、ワールドに含める参照（asset:）が入ることを確かめる。
 */
const origin = requiredEnv('SMOKE_ORIGIN');
const apiOrigin = process.env.SMOKE_API_ORIGIN ?? origin;
const runId = requiredEnv('SMOKE_RUN_ID');
const DEFAULT_WORLD = 'default';
const worldId = process.env.SMOKE_WORLD ?? DEFAULT_WORLD;
/** sandbox の Worker が初期化を終えたときのログ（`[Sandbox:<Component の型>] 初期化完了`） */
const SKY_READY = '[Sandbox:sky:starry] 初期化完了';
/** Home の看板のリミックスのボタン（worlds/default.yaml の signpost-remix） */
const REMIX_BUTTON = '編集・リミックス';
/** エディタの素材の欄に入る、ドライブの画像の参照 */
const DRIVE_IMAGE_REF = /^asset:[A-Za-z0-9_-]{43}\.webp$/;

test.use({ baseURL: origin, screenshot: 'only-on-failure', trace: 'retain-on-failure' });

test('紹介のページから登録してそのままログインし、ホームに入って pen の Worker が動く', async ({ page }, testInfo) => {
    const account = smokeAccount(runId, 'w');
    const consoleEntries: ConsoleEntry[] = [];
    // Worker の console も page の console に届く
    page.on('console', (message) =>
        consoleEntries.push({ source: 'page', type: message.type(), text: message.text() }),
    );
    page.on('pageerror', (error) => consoleEntries.push({ source: 'pageerror', type: 'error', text: String(error) }));
    const created: string[] = [];

    try {
        await test.step('紹介のページから登録する', async () => {
            await page.goto('/');
            await page.getByRole('button', { name: '新規登録', exact: true }).click();
            await expect(page).toHaveURL(/\/\?mode=register$/);
            const dialog = page.getByRole('dialog', { name: '新規登録' });
            await dialog.getByLabel('表示名').fill(account.displayName);
            await dialog.getByLabel('ID', { exact: true }).fill(account.handle);
            await dialog.getByLabel('メールアドレス').fill(account.email);
            await dialog.getByLabel('パスワード', { exact: true }).fill(account.password);
            // 表示名・ID の重複の確認が終わるまで登録できない
            await expect(dialog.getByText('この表示名は使用できます')).toBeVisible();
            await expect(dialog.getByText('この ID は使用できます')).toBeVisible();
            await dialog.locator('form').getByRole('button', { name: '登録', exact: true }).click();
        });

        await test.step('ロビーを通らず、ホームのインスタンスへ自動で入る', async () => {
            created.push(await enterInstance(page));
        });

        if (worldId !== DEFAULT_WORLD) {
            await test.step(`ホームを ${worldId} に変えて開き直す`, async () => {
                const response = await page.request.put(new URL('/api/v1/users/me/home', apiOrigin).toString(), {
                    headers: { origin },
                    data: { worldRef: worldId },
                });
                expect(response.ok(), `ホームを変えられません: ${response.status()}`).toBe(true);
                await page.goto('/');
                created.push(await enterInstance(page));
            });
        }

        await test.step('pen の Worker が読み込まれ、描画する', async () => {
            // WorkerModHost は mod の検証を通ったあとに描かれ、中身は Worker が送る UI で埋まる
            // 読み込めなかった mod は案内（region）に出る。出たら待たずに理由を添えて落とす
            const pen = penHost(page);
            const rejection = rejectionNotice(page);
            await expect(pen.or(rejection).first()).toBeAttached({ timeout: 30_000 });
            if ((await rejection.count()) > 0) {
                throw new Error(`mod を読み込めませんでした: ${(await rejection.innerText()).replace(/\s+/g, ' ')}`);
            }
            await expect(pen.locator('*').first()).toBeAttached({ timeout: 20_000 });
            expect(page.workers().length, 'sandbox の Worker が起動していません').toBeGreaterThan(0);
            await expect
                .poll(() => consoleEntries.some((entry) => entry.text.includes('[Sandbox:pen:pen] 初期化完了')), {
                    message: 'pen の Worker が初期化を終えていません',
                    timeout: 15_000,
                })
                .toBe(true);
        });

        if (worldId === DEFAULT_WORLD) {
            await test.step('Home の奥の層に星空（sky:starry）の描く面があり、絵（core:image）がすべて読み込まれる', async () => {
                const backdrop = page.locator('[data-world-backdrop]');
                await expect(backdrop, '奥の層（data-world-backdrop）がありません').toBeAttached({ timeout: 20_000 });
                // sky:starry は Ubi.surface で開いた canvas（OffscreenCanvas を Worker に渡したもの）に描く。大きさが 0 でないこと
                await expect(
                    backdrop.locator('canvas').first(),
                    '奥の層に描く面（canvas）が見えません。sky:starry が動いていないか、奥の層より前の版かもしれません',
                ).toBeVisible({ timeout: 20_000 });
                await expect
                    .poll(() => consoleEntries.some((entry) => entry.text.includes(SKY_READY)), {
                        message: 'sky:starry の Worker が初期化を終えていません',
                        timeout: 15_000,
                    })
                    .toBe(true);
                const images = page.locator('[data-image-surface] img');
                await expect
                    .poll(() => images.count(), {
                        message: 'Home に core:image の絵がありません（素材をワールドに含める前の版かもしれません）',
                        timeout: 15_000,
                    })
                    .toBeGreaterThan(0);
                await expect
                    .poll(() => images.evaluateAll(unloadedImageSources), {
                        message: '読み込めていない絵があります（src の一覧）',
                        timeout: 20_000,
                    })
                    .toEqual([]);
                const skyErrors = consoleEntries.filter((entry) => entry.text.includes('星空を描けませんでした'));
                expect(skyErrors, formatConsole(skyErrors)).toEqual([]);
            });
        }

        await test.step('署名・Worker のエラーがコンソールに出ていない', async () => {
            // 起動直後の非同期のエラーも拾うため、少し待ってから見る
            await page.waitForTimeout(2_000);
            const fatal = fatalConsoleEntries(consoleEntries);
            expect(fatal, formatConsole(fatal)).toEqual([]);
        });

        if (worldId === DEFAULT_WORLD) {
            const remix = page.getByRole('button', { name: REMIX_BUTTON, exact: true });
            const picker = page.getByRole('dialog', { name: REMIX_BUTTON });
            await test.step('Home の看板で新しいリミックスを選ぶと、別の表示名のコピーが開く', async () => {
                await remix.click();
                await picker.getByRole('button', { name: '新しくリミックス' }).click();
                await page.waitForURL(/\/worlds\/new\?from=/, { timeout: 20_000 });
                const from = new URL(page.url()).searchParams.get('from') ?? '';
                expect(from, 'コピーの元が Home の URL ではありません').toMatch(/\/worlds\/default\.yaml$/);
                // コピーを読めると、エディタの画面に Home の看板の文字が出る
                await expect(page.getByText('机のペンで空に描けます').first()).toBeVisible({ timeout: 30_000 });
                await expect(page.locator('header')).toContainText('Ubichill Home（リミックス）');
            });
            await test.step('保存した後は Home の看板から同じワールドを編集できる', async () => {
                await page.keyboard.press('Control+s');
                await page.waitForURL(/\/world\/[^/]+\/edit$/, { timeout: 20_000 });
                const saved = page.url();
                const savedId = new URL(saved).pathname.split('/')[2];
                const resource = new URL(`/api/v1/worlds/${savedId}`, apiOrigin);
                const home = new URL('/api/v1/users/me/home', apiOrigin).toString();
                try {
                    await expect(page.locator('header')).toContainText('下書き（未公開）');
                    await page.goto('/');
                    created.push(await enterInstance(page));
                    await remix.click();
                    await picker.getByRole('button', { name: /Ubichill Home（リミックス）/ }).click();
                    await expect(page).toHaveURL(saved);
                    await expect(page.locator('header')).toContainText('Ubichill Home（リミックス）');
                    const update = page.waitForResponse(
                        (response) =>
                            response.request().method() === 'PUT' &&
                            new URL(response.url()).pathname === '/api/v1/worlds',
                    );
                    await page.keyboard.press('Control+s');
                    expect((await update).ok()).toBe(true);
                    const list = await page.request.get(new URL('/api/v1/users/me/worlds', apiOrigin).toString());
                    expect((await list.json()).worlds).toEqual([
                        expect.objectContaining({
                            id: savedId,
                            remixOf: expect.objectContaining({ worldId: DEFAULT_WORLD }),
                        }),
                    ]);
                    await test.step('自分のリミックスの看板は選択画面を挟まず編集に戻る', async () => {
                        const changed = await page.request.put(home, {
                            headers: { origin },
                            data: { worldRef: savedId },
                        });
                        expect(changed.ok()).toBe(true);
                        await page.goto('/');
                        created.push(await enterInstance(page));
                        await remix.click();
                        await expect(page).toHaveURL(saved, { timeout: 15_000 });
                        await expect(page.locator('header')).toContainText('Ubichill Home（リミックス）');
                    });
                } finally {
                    await page.request.put(home, { headers: { origin }, data: { worldRef: DEFAULT_WORLD } });
                    await page.request.delete(resource.toString(), { headers: { origin } });
                }
            });
        }
    } finally {
        await writeFile(testInfo.outputPath('console.log'), `${formatConsole(consoleEntries)}\n`);
        for (const id of created) {
            const response = await page.request.delete(
                new URL(`/api/v1/instances/${encodeURIComponent(id)}`, apiOrigin).toString(),
                {
                    headers: { origin },
                },
            );
            if (!response.ok()) console.warn(`インスタンス ${id} を消せませんでした: ${response.status()}`);
        }
    }
});

test('セッション取得が一時的に失敗しても、CLI 承認画面で別のアカウントに切り替えられる', async ({ page }) => {
    const target = { origin, apiOrigin };
    const first = smokeAccount(runId, 'first');
    const second = smokeAccount(runId, 'second');
    await test.step('プレビューにテスト用のアカウントを 2 件作る', async () => {
        await register(fetch, target, first);
        await register(fetch, target, second);
    });

    const approvePath = '/cli/authorize';
    // ログインの入り口（/）。ログインしたら承認画面へ戻る
    const signInUrl = /\/\?next=%2Fcli%2Fauthorize$/;
    const switchAccount = page.getByRole('button', { name: '別のアカウントで承認する' });
    await test.step('1 人目で承認画面を開く', async () => {
        await page.goto(approvePath);
        await expect(page).toHaveURL(signInUrl);
        await login(page, first);
        await expect(page).toHaveURL(/\/cli\/authorize$/);
        await expect(page.getByText(first.displayName, { exact: true })).toBeVisible();
    });

    await test.step('ログアウト直後の get-session を 503 にする', async () => {
        const sessionRoute = '**/api/auth/get-session**';
        await page.route(sessionRoute, (route) => route.fulfill({ status: 503, json: { message: '一時的な障害' } }));
        await Promise.all([
            page.waitForResponse(
                (response) => new URL(response.url()).pathname === '/api/auth/get-session' && response.status() === 503,
            ),
            switchAccount.click(),
        ]);
        await expect(page).toHaveURL(signInUrl);
        await openLogin(page);
        await page.unroute(sessionRoute);
    });

    await test.step('2 人目で同じ承認画面に戻る', async () => {
        await login(page, second);
        await expect(page).toHaveURL(/\/cli\/authorize$/);
        await expect(page.getByText(second.displayName, { exact: true })).toBeVisible();
        await expect(page.getByText(first.displayName, { exact: true })).toHaveCount(0);
    });
});

test('ワールドのエディタで背景の画像を上げると、欄にワールドに含める参照（asset:<hash>.webp）が入る', async ({
    page,
}) => {
    const account = smokeAccount(runId, 'e');
    const uploaded: string[] = [];
    try {
        await test.step('テスト用のアカウントを作ってログインする（API）', async () => {
            await register(fetch, { origin, apiOrigin }, account);
            const response = await page.request.post(new URL('/api/auth/sign-in/email', apiOrigin).toString(), {
                headers: { origin },
                data: { email: account.email, password: account.password },
            });
            expect(response.ok(), `ログインできません: ${response.status()}`).toBe(true);
        });

        await test.step('新しいワールドのエディタで、環境の「背景の画像」の欄から PNG を上げる', async () => {
            await page.goto('/worlds/new');
            const field = page.getByLabel('背景の画像の URL', { exact: true });
            await expect(field, 'エディタの環境に「背景の画像」の欄がありません').toBeVisible({ timeout: 30_000 });
            const chooser = page.waitForEvent('filechooser');
            await field.locator('xpath=..').getByRole('button', { name: 'アップロード', exact: true }).click();
            await (await chooser).setFiles({
                name: 'smoke.png',
                mimeType: 'image/png',
                buffer: Buffer.from(gradientPng(8, 8)),
            });
            // 上げられなければ欄の下に理由（role=alert）が出る。出たらその文で落とす
            const alert = field.locator('xpath=..').getByRole('alert');
            await expect
                .poll(
                    async () => ((await alert.count()) > 0 ? `失敗: ${await alert.innerText()}` : field.inputValue()),
                    {
                        message: '欄にワールドに含める参照（asset:<hash>.webp）が入りません',
                        timeout: 20_000,
                    },
                )
                .toMatch(DRIVE_IMAGE_REF);
            uploaded.push((await field.inputValue()).slice('asset:'.length));
        });
    } finally {
        for (const file of uploaded) {
            const response = await page.request.delete(
                new URL(`/api/v1/assets/${encodeURIComponent(file)}`, apiOrigin).toString(),
                { headers: { origin } },
            );
            if (!response.ok()) console.warn(`素材 ${file} を消せませんでした: ${response.status()}`);
        }
    }
});

/** 紹介のページの「ログイン」でダイアログを開く（開いていればそのまま）。 */
async function openLogin(page: Page) {
    const dialog = page.getByRole('dialog', { name: 'ログイン' });
    if (!(await dialog.isVisible())) await page.getByRole('button', { name: 'ログイン', exact: true }).click();
    await expect(dialog.locator('form').getByRole('button', { name: 'ログイン', exact: true })).toBeVisible();
    return dialog;
}

async function login(page: Page, account: SmokeAccount): Promise<void> {
    const dialog = await openLogin(page);
    await dialog.getByLabel('メールアドレス').fill(account.email);
    await dialog.getByLabel('パスワード', { exact: true }).fill(account.password);
    await dialog.locator('form').getByRole('button', { name: 'ログイン', exact: true }).click();
}

/** 読み終わっていない・読めなかった <img> の src（ブラウザの中で走らせる） */
function unloadedImageSources(images: Element[]): string[] {
    return images
        .filter((image) => !(image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0))
        .map((image) => image.getAttribute('src') ?? '(src なし)');
}

function penHost(page: Page) {
    return page.locator('[data-entity-type="pen:pen"]').first();
}

function rejectionNotice(page: Page) {
    return page.getByRole('region', { name: 'mod の読み込み状況' });
}

/** ホームの部屋の URL になるまで待ち、その ID を返す。プレビューの同梱ワールドは署名が無く、入室の前に確認を求められる。 */
async function enterInstance(page: Page): Promise<string> {
    await page.waitForURL(/\/instance\/[^/]+$/, { timeout: 30_000 });
    const id = decodeURIComponent(new URL(page.url()).pathname.split('/').pop() ?? '');
    const unsigned = page.getByText('作者を確認できないワールドです');
    await expect(penHost(page).or(rejectionNotice(page)).or(unsigned).first()).toBeAttached({ timeout: 30_000 });
    if (await unsigned.isVisible()) await page.getByRole('button', { name: '確認', exact: true }).click();
    return id;
}

function requiredEnv(name: string): string {
    const value = process.env[name];
    if (!value) throw new Error(`${name} がありません。src/cli.ts から走らせてください`);
    return value;
}
