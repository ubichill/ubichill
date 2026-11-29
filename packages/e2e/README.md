# @ubichill/e2e

プレビュー環境（`https://pr-<番号>.ubichill.com`）とローカルの `pnpm dev` に対するスモークテスト。2 段ある。

| 段 | 中身 | 目安 |
|---|---|---|
| API と WebSocket（`--suite=api`） | 2 人が登録・ログイン → ワールドの一覧に `default` がある → インスタンスを作る → 2 人が `world:join` して `world:snapshot` を受け取る → `cursor:move` が相手に `cursor:moved` で届く（双方向）→ 共有状態（`state:update` → 相手に `state:changed`、`state:get`、古い revision の書き込みが競合になる）→ インスタンスを消す。続けて下の「管理者」「ワールドの素材」 | 10 秒前後 |
| ブラウザ（`--suite=browser`、Playwright の chromium） | ログイン画面から登録・ログイン → ロビーを通らずホームのインスタンス（既定 `default`）へ自動で入る（署名の無いワールドの確認を通す。`--world` が `default` 以外なら API でホームを変えて `/` を開き直す）→ pen の Worker が初期化を終え、描画する → ホームが公式の Home（`default`）なら、奥の層（`[data-world-backdrop]`）に星空（`sky:starry`）の描く面（canvas）が見え、その Worker が初期化を終え、絵（`[data-image-surface] img`）がすべて読み込まれる → mod の検証（lock・作者署名）・Worker のエラー・捕まえられなかった例外がコンソールに出ていない。別の試験で、CLI 承認画面のアカウントの切り替えと、ワールドのエディタ（`/worlds/new`）の「背景の画像」の欄から PNG を上げると欄に `asset:<hash>.webp` が入ること | 30〜60 秒 |

API の段の続き（前の段が落ちたら飛ばす。後片付けの段だけは走らせる）:

| まとまり | 確かめること |
|---|---|
| 管理者 | 一般のアカウントが `GET /api/v1/admin/server-info` を 403 で断られる。`SMOKE_OFFICIAL_PASSWORD` があれば、公式アカウント（ID `ubichill`・管理者）でパスワードでログインして同じ API を読め（`info` がある）、最後にログアウトする。無ければ理由を出して飛ばす（全体の成否は変えない） |
| Home に含めた素材 | `GET /api/v1/worlds/default` のサムネイル・`core:image` の `src`（子も）がすべて `…/worlds/default.assets/<パス>?v=<16 文字>` を指す。それぞれ 200・拡張子どおりの Content-Type・`nosniff`・CSP の `sandbox`（SVG のスクリプトを動かさない）で、中身の SHA-256 が `?v=` と合う（CDN に古い絵が残っていない）。`spec.assets` に無いパスは 404 |
| フィード | `GET /api/v1/feeds/instances.lively?limit=3` がログインせずに 200 で読め、cache の頭が付き、件数を守り、1 件ずつが決まった形（ID・ワールド・2 人以上の人数・上限。個人の情報を持たない）。知らないフィードは 404。preview の公式ワールドは署名しないので、スモークのインスタンスはフィードに出ない（並べ方は単体テスト） |
| ドライブ | `POST /api/v1/assets` に 8x8 の PNG（コードで作る）を送ると WebP に作り直されて 201（`hash`・`url`・`contentType`・大きさ）。`GET /api/v1/assets/<hash>.webp` は 200・`image/webp`・中身の SHA-256 が `hash` と合う・`Range` に 206 と `Content-Range`。16x16 の WebM（映像のトラックだけでコマは無い入れ物。`Info` の `Title` を入れてある）は変換されずに同じ大きさで置かれ、`Title` だけが消える |
| ワールドの素材 | 上げた画像を `asset:<hash>.webp`（サムネイルと `core:image`）、動画を `asset:<hash>.webm`（背景の動画）として含めた `v1alpha2` のワールドを `PUT /api/v1/worlds`（署名なし）で保存できる。`GET /api/v1/authors/<ID>/worlds/<名前>` で読むと、どれも `…/<名前>.assets/<hash>.<拡張子>?v=<ハッシュの頭>` になる。その URL は `/api/v1/assets/<hash>.<拡張子>` へ 302 で回り、たどると素材が返る。`spec.assets` に無いドライブのファイル名は 404。ドライブにない素材（`hill.svg`）・ハッシュがファイル名と合わない素材を含めたワールドは 400（`invalid-definition`）。最後にワールドと素材を消す |

「Home に含めた素材」「ワールドの素材」「奥の層の星空」は、素材をワールドに含める機能・奥の層（#413〜#416）より前の版のプレビューでは落ちる（文に「前の版かもしれません」と出る）。

## 走らせ方

```sh
# プレビュー（本番 ubichill.com には走らせない。登録にメール確認が要り、テストのデータが残るため断る）
mise exec -- pnpm smoke https://pr-123.ubichill.com

# ローカルの pnpm dev（画面 :3000・API :3001。localhost の画面なら API は :3001 とみなす）
mise exec -- pnpm smoke http://localhost:3000

# 画面と API のポートが違うとき・片方だけ走らせるとき
mise exec -- pnpm smoke http://localhost:3200 --api=http://localhost:3201 --suite=api
```

初めてブラウザの段を走らせる前に `mise exec -- pnpm --filter @ubichill/e2e exec playwright install --only-shell chromium` を走らせる。

| 引数 | 既定 | 意味 |
|---|---|---|
| `--suite` | `all` | `api`・`browser`・`all` |
| `--world` | `default` | 入るワールドの ID（ブラウザの段ではホームにする） |
| `--api` | 画面と同じ（localhost は :3001） | API（backend）の URL |
| `--report` | なし | 結果の JSON（CI はこれをプレビューのコメントに載せる） |
| `--artifacts` | `packages/e2e/smoke-results` | スクリーンショット・トレース・コンソールのログ |

| 環境変数 | 既定 | 意味 |
|---|---|---|
| `SMOKE_OFFICIAL_PASSWORD` | なし | 公式アカウント（管理者）のパスワード（相手の環境の `OFFICIAL_ACCOUNT_PASSWORD`）。あれば管理者だけの API を読めることも確かめる。無い・空なら、その段を飛ばす |
| `SMOKE_OFFICIAL_EMAIL` | `ubichill@ubichill.com` | 公式アカウントのログイン用メール（相手の環境の `OFFICIAL_ACCOUNT_EMAIL`） |

相手の環境に要るもの: `SKIP_EMAIL_VERIFICATION=true`（登録が即時）、`WORLDS_SERVE_UNSIGNED_REPOSITORY=true`（同梱ワールドに入れる）、`VITE_ENVIRONMENT=development`（未署名の自オリジンの mod を動かせる）。プレビューとローカルの `pnpm dev` はどれも満たす。

## PR の修正を検証する

バックエンドとフロントエンドの両方が PR の head に切り替わってから、スモークを走らせる。手元での確認には `gh`・`curl`・`jq` が必要。例は PR #372 の場合。

```sh
pr=372
sha=$(gh pr view "$pr" --json headRefOid --jq .headRefOid)
.github/scripts/wait-preview.sh "$pr" "$sha" &&
  mise exec -- pnpm smoke "https://pr-$pr.ubichill.com" --report=/tmp/ubichill-smoke.json
```

ブラウザの段は、2 件のテスト用アカウントで CLI 承認画面からの切り替えも確かめる。ログアウト直後にセッション取得が一時的に失敗する場合を含む。失敗した操作は `smoke-results/playwright-report.json` と `smoke-results/browser/` のトレースで確認できる。

## 後片付け

作ったインスタンス（ホームを含む）・ワールド・ドライブに上げた素材は最後に消す（途中で落ちても消す）。アカウントは消さない（プレビューは DB ごと消える）。ID・表示名・メールアドレスはどれも `smoke` で始まり、走りごとの ID（`smoke_<run>_a` など）が付く。ワールドの名前は `smoke-<run>`。公式アカウントのログインは確かめた後にログアウトする。

## CI

`ci.yml` の `preview-status` が、プレビューのフロントエンドとバックエンドが PR の head のコミットで応答するのを待ってから走らせ、結果をプレビューのコメントの「スモーク（API）」「スモーク（ブラウザ）」の行に載せる。今は情報だけで、落ちてもマージは止めない（`continue-on-error`）。落ちたときはスクリーンショット・トレース・コンソールのログを成果物 `smoke-results` に残す。

- 公式アカウントで確かめる段には、リポジトリの Secret `PREVIEW_OFFICIAL_ACCOUNT_PASSWORD`（プレビューの `OFFICIAL_ACCOUNT_PASSWORD` と同じ値）を `SMOKE_OFFICIAL_PASSWORD` として渡す。Secret が無い（フォークからの PR も）と空になり、その段は飛ばす。
- chromium の headless shell（CDN から・キャッシュする）が入らなければ止める。OS の依存（apt）は、ミラーに届かないと入らないので、時間を区切って 3 回まで試し、それでも入らなければ警告を出して進む（ランナーにはほぼ入っている。足りなければブラウザの段が起動できずに落ちる）。apt のミラーの一覧は、元の行（Azure）の後ろに Ubuntu 公式を足す。どちらも落ちたことがある。

CI で増える時間の目安（プレビューの立ち上がりを待つ時間は別）: 依存の導入 30〜60 秒、chromium の headless shell と OS の依存の導入 30〜90 秒（ブラウザはキャッシュする。ミラーが落ちていると OS の依存で最長 10 分）、スモーク本体 1 分前後。合わせて 2〜4 分。
