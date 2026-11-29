import type { SmokeAccount } from './account.ts';
import { type ApiDeps, type ApiSmokeContext, need } from './apiContext.ts';
import { expectStatus, isRecord, preview, requestJson, requestRaw, signIn, signOut } from './http.ts';
import type { Step } from './steps.ts';

/** 管理者だけが読める、書き換えない API（コントロールパネルの「全般」） */
export const ADMIN_READ_PATH = '/api/v1/admin/server-info';

export const OFFICIAL_SKIP_REASON =
    'SMOKE_OFFICIAL_PASSWORD が無いので飛ばしました（CI では Secret PREVIEW_OFFICIAL_ACCOUNT_PASSWORD を渡す）';

/**
 * 管理者の権限。一般のアカウントが断られることはいつも確かめ、公式アカウント（管理者）で読めることは、
 * パスワードが渡されたときだけ確かめる（パスワードは Secret で、無い環境では飛ばす）。
 */
export function adminSteps({ fetchFn, target }: ApiDeps, official: SmokeAccount | undefined): Step<ApiSmokeContext>[] {
    return [
        {
            name: `管理者だけの API（${ADMIN_READ_PATH}）は一般のアカウントを 403 で断る`,
            run: async (context) => {
                const cookie = need(context.alice.session, 'ログイン').cookie;
                expectStatus(await requestRaw(fetchFn, target, ADMIN_READ_PATH, { cookie }), 403, '一般のアカウント');
                return context;
            },
        },
        {
            name: '公式アカウント（管理者）でログインし、管理者だけの API を読める',
            skip: official ? undefined : OFFICIAL_SKIP_REASON,
            run: async (context) => {
                const account = need(official, '公式アカウントのパスワード');
                const session = await signIn(fetchFn, target, account).catch((error: unknown) => {
                    const reason = error instanceof Error ? error.message : String(error);
                    throw new Error(
                        `公式アカウント（${account.email}）でログインできません。Secret とプレビューの OFFICIAL_ACCOUNT_PASSWORD が合っているか確かめてください: ${reason}`,
                    );
                });
                try {
                    const settings = await requestJson(fetchFn, target, ADMIN_READ_PATH, { cookie: session.cookie });
                    if (!isRecord(settings) || !isRecord(settings.info)) {
                        throw new Error(`サーバーの情報（info）がありません: ${preview(settings)}`);
                    }
                } finally {
                    // 管理者のログインを残さない
                    await signOut(fetchFn, target, session);
                }
                return context;
            },
        },
    ];
}
