# @ubichill/cli

## 1.6.0

### Minor Changes

- dec83b2: Component の種類 `category`（`'visual'` 見た目・`'script'` スクリプト・`'data'` データ）を足した。

  - Worker の `config.category` で書くと manifest に入り、World Editor の部品の一覧（コンポーネントの追加・アセット欄）が種類の見出しで分かれる。ヒエラルキーでは、見た目の部品が無い Entity にスクリプト・データの印を出す。書かなければ描き方から決まる（`dataOnly` はデータ、描くものは見た目、描かないものはスクリプト）。
  - 種類は見せ方だけで、動きや権限は変えない。manifest の schema は値を制限せず（種類を足しても古い Host が mod ごと断らない）、`ubichill build` が 3 つ以外の値を止める。
  - shared に `COMPONENT_CATEGORIES`・`ComponentCategory`・`isComponentCategory` を足した。

- c5b4a31: 動画のファイルを流す本体の部品 `core:video` を足し、`core:media`（mod が参照で指して動画を描く場所）を無くした。

  - `core:video`: `src`（上げた動画・外のサイトの動画のファイル・`asset:<パス>`）・`fit`・`loop`・`sound`。見る人ごとに流れる。音は、見る人がページを操作したとブラウザが数えてから出す。YouTube などのページの URL は、エディタと公開で動画プレイヤー（mod）へ案内する（ワールドを読むときは断らない）。
  - `core:media` を無くした。前の版のワールドの `core:media` は知らない本体の部品として残し、何も描かない（エディタは「無くなった部品」と代わりを知らせる）。mod の動画は `mediaTargets` で自分の枠に描く。`core:media` を指す前の版の mod（動画プレイヤー 4.x）は動画が映らず、Host が mod の更新を促す。
  - 公開済みの manifest のプレハブにある知らない `core:*`（`core:media` など）は、読む側では断らない（動画プレイヤー 4.1.0 を読み続けられる）。作る側（`ubichill build`）だけが断る。
  - SDK: `CORE_COMPONENT_TYPES` に `video` を足した。`media` は名前だけ残し（Host は描かない）、`Ubi.runtime.supports('media:surface')` は常に false。
  - CLI: `component: 'core:media'` を指す参照フィールドがあればビルドを止める（データだけの型も）。
  - mod の動画（`Ubi.media`）: 読み込みの許可を待つ間も、見せる・隠すをすぐ効かせる（続けて destroy すると、空の黒い面が見せたまま残っていた）。destroy した面は隠し、同じ面にもう一度読み込めるようにした（destroy の後の load が待ったままになっていた）。

- 8e08e91: ワールドに含めた素材（`asset:<パス>`・`<名前>.assets/`）に対応する。`ubichill install`・`update` は素材のファイルからハッシュを計算して `spec.assets` と `apiVersion` を書き（`--check` は食い違いで落ちる）、`verify` は素材の中身も確かめる。`--require-asset-files` を付けると、ドライブのファイル名の素材も手元のファイルを要る（本体のリポジトリのワールド用。`install`・`update`・`verify`）。`publish --out` は素材も書き出し、本体への公開は本体が配れない素材（エディタで上げたもの以外）を含むワールドを断る。`dev` は素材を配り（world.yaml の無いときも、奥の層の Component があれば v1alpha2 で作る）、`world build` は `--world-url` で素材の URL を決められる。`prefab add` は奥の層のプレハブを置くと版を上げ、`install @作者/mod`・`prefab` は素材の参照を書いただけのワールドに `ubichill install` の案内を出す。

### Patch Changes

- d9c698f: mod がフィードを読む `Ubi.feed` と、見る人にほかのインスタンスへ移るかを尋ねる `Ubi.portal` を追加し、Host ⇔ Worker のプロトコルを v9 にした（古い Host には `Ubi.feed`・`Ubi.portal` 自体が無いので、`Ubi.runtime?.supports('feed')`・`supports('portal')` で確かめてから使う）。

  - `await Ubi.feed.read('instances.lively', { limit })` で、このサーバーの今にぎわっているインスタンス（`{ id, worldId, worldName, thumbnail?, people, capacity }` の人数の多い順）を読む。mod が読めるのは公開のフィードだけで、件数は Host が 1〜上限（`instances.lively` は 20、既定 5）に収める。読めない画面（world.html）は `FEED_UNAVAILABLE`、知らない名前・個人のフィードは `FEED_NOT_ALLOWED`、通信の失敗・時間切れは `FEED_READ_FAILED`。
  - `await Ubi.portal.open(instanceId, { label })` で本体の確かめる画面を出し、見る人が選べばそのインスタンスへ移る。移らずに流れが終わったら解決し、移ったときは mod も止まるので解決しない。行き先はこのサーバーのインスタンスの ID だけ（`PORTAL_INVALID_INSTANCE`）。確かめる画面はページに 1 つで、同じ mod は前の流れが終わってから 3 秒は頼めない（`PORTAL_BUSY`）。移れない画面（world.html・エディタのプレビュー）は `PORTAL_UNAVAILABLE`。確かめる画面には本体が引いた行き先のワールドの名前を先に出し、`label` は引けないときだけ使う。
  - 権限 `feed:read`・`portal:travel`（どちらも safe）を足した。`ubichill build` は `Ubi.feed`・`Ubi.portal` を使う Component にこれらの権限を付ける。
  - 型 `FeedName`・`FeedItem`・`FeedItems`・`LivelyInstance`・`FeedReadOptions`・`PortalOpenOptions` を公開する。

- 2ce0b7d: mod が自分の Component の箱に描く面 `Ubi.surface` を追加し、Host ⇔ Worker のプロトコルを v8 にした（古い Host には `Ubi.surface` 自体が無いので、`Ubi.runtime?.supports('surface')` で確かめてから使う）。

  - `await Ubi.surface.open()` で Host が箱に `<canvas>` を置き、`transferControlToOffscreen()` した `OffscreenCanvas` を Worker に移す。2D・WebGL・WebGL2 で描ける（three.js も動く）。`surface.onFrame((frame) => ...)` は Worker の中で毎フレーム呼ばれ、Host には何も送らない（Worker に `requestAnimationFrame` が無ければ Host の tick で回す）。
  - 大きさ（箱 × devicePixelRatio。比は 2 まで・画素数は 4K 相当まで）と止める合図（タブが裏・画面の外は `paused`、「動きを減らす」は止まった 1 枚だけ描く `still`）は Host が決め、`EVT_SURFACE_STATE` で届く。SDK が canvas の大きさを合わせてから `onFrame` を呼ぶ。mod が面の canvas の `width`・`height`・`drawingBufferStorage` で上限を超える値を書いても、Worker の封鎖が上限に抑える（mod が自分で作った OffscreenCanvas には上限をかけない）。
  - `open()` は、OffscreenCanvas を移せない（`UNSUPPORTED_FEATURE`）・権限が無い（`CAPABILITY_*`）とき以外の一時的な失敗（置く場所がまだ無い・タイムアウトなど）のあとに、もう一度呼べば開き直せる。
  - `frame.pointer` は Host の入力（ビューポートの座標）を面の座標（CSS px）に直したもの。面がポインタを受けない層（ワールドの後ろ）でも読める。
  - 権限 `surface:draw`（safe）を足した。`ubichill build` は `Ubi.surface` を使う Component にこの権限を付ける。
  - Worker の封鎖で、WebGL の `WEBGL_debug_renderer_info`・`WEBGL_debug_shaders` を無いことにし、`UNMASKED_VENDOR_WEBGL`・`UNMASKED_RENDERER_WEBGL` は null、`VENDOR`・`RENDERER` は一般的な値を返すようにした（端末を見分けられる GPU の名前を mod に渡さない）。

- Updated dependencies [dec83b2]
- Updated dependencies [c5b4a31]
- Updated dependencies [d9c698f]
- Updated dependencies [d9c698f]
- Updated dependencies [2ce0b7d]
- Updated dependencies [cfbb0cd]
- Updated dependencies [8e08e91]
- Updated dependencies [8e08e91]
- Updated dependencies [5f1c55e]
  - @ubichill/shared@1.19.0
  - @ubichill/loader@1.5.0

## 1.5.0

### Minor Changes

- 3e84c47: `ubichill init mod` の雛形に、AI エージェント向けの skill `ubichill-mod` を入れる。Codex が読む `.agents/skills/` と Claude Code が読む `.claude/skills/` に同じ中身で置く。Worker の中でできないこと（DOM・`fetch`・`eval`・CORS）、`Ubi.state` での共有と保存、権限、公開した版を変えない決まりを書き、API はインストールした `ubichill` の README と型を正とするよう案内する。
- 8788983: `ubichill init mod|world` の雛形に、GitHub Pages へ公開するワークフロー（`.github/workflows/pages.yml`）と README を足す。mod はビルド（公開済みの版の履歴を引き継ぐ）→ 署名 → 署名の検査 → 前の版を残して `gh-pages` に足す → 配置を確かめてカタログに登録、ワールドは署名して書き出し → 検査 → 配置。Action は commit の SHA で固定し、署名の鍵は Secret `UBICHILL_CREDENTIALS`、公開先は既定で `https://<owner>.github.io/<repo>`（リポジトリの変数 `UBICHILL_PUBLIC_URL` で変えられる）。mod の雛形の Component は `ui:render` を宣言し、最初のビルドで capability の注意が出ないようにする。

  `publish` に `--require-registration` を足す。ユーザーページ・カタログに登録できない作品があれば終了コード 2 で終わる（既定は今までどおり警告だけで 0）。雛形のワークフローはこれを使い、署名の鍵は使うステップにだけ渡し、`npm ci --ignore-scripts`・`persist-credentials: false`・書く権限はジョブだけにする。

- 2a8df33: Entity に表示名（`name`、日本語も可・50 文字まで）を足す。参照は今まで通り `id` で行う。置いたプレハブの親は、`prefab-<乱数>` ではなくプレハブの名前の id（`pen-set`、2 つ目から `pen-set-2`）と、プレハブの `name` の表示名になる（`ubichill prefab add` も同じ）。
- 26c5bbc: mod を書かなくてもワールドに置ける本体の部品を足す: 画像（`core:image`）・文字（`core:text`）・ほかのワールドへの入口（`core:portal`）。ワールドの背景に画像を敷けるようにする（`environment.backgroundImage`・`backgroundImageFit`）。ワールドの作者は画像をこのサーバーに上げられる（`POST /api/v1/assets`。作り直した WebP を中身のハッシュの URL で配る。1 人 200 枚・200 MB まで。マイグレーション 0045）。

  mod に埋め込まれる本体の部品の一覧が増えたので、公式ワールド（弾幕）の mod danmaku を 1.0.5 に上げる。

- 4ca3146: ワールドの公開（作者の署名付き）にサムネイルを必要にする。World Editor の公開・`ubichill publish`・本体の保存（署名付き）が、サムネイルの無いワールドを断る（下書きと署名の無い保存には求めない。shared の `worldPublishProblem`）。公式ワールド（Ubichill Home・弾幕・WASM デモ）にサムネイルを付ける。入口（`core:portal`）は、行き先のワールドのサムネイルを丸い窓に出し、上に名前を出す。

### Patch Changes

- dabeae7: 公開環境の追加に気付けて、取り消しやすくする（#184）。CLI・CI を公開環境として足す承認（`POST /api/v1/cli-auth/requests/:id/approve`）は、直近の本人確認（パスワードを 10 分以内に確かめた、パスワードの無い人は 10 分以内にログインした）を求め、足りなければ 403 `reauth-required` で断る。ブラウザで公開するときの自動の登録はこれまでどおり確認を出さない。ログイン方法の追加・解除（フェディバースの連携の開始 `POST /api/auth/fediverse/start` の `intent: 'link'`・`DELETE /api/v1/users/me/login-methods/:id`・メールアドレスとパスワードの追加 `POST /api/v1/users/me/email`・`/me/email/verify`）も直近の本人確認を求め（奪った古いセッションで攻撃者のログイン手段を足させない）、足したときのパスワードの確認の時刻はセッションのログインの時刻にする。追加の通知メールに種類・名前・鍵の指紋と、その環境を目立たせた設定の画面（`/settings/publishing?environment=<id>`）へのリンクを載せる。公開環境の名前（`PublishingEnvironmentNameSchema`）は U+2028・U+2029 も受け付けない。shared に `signingKeyFingerprint`・`publishingEnvironmentKindLabel`・`publishingEnvironmentSettingsPath` を足す。`ubichill login` と `ubichill ci create` は、承認画面と見比べる鍵の指紋を出す。
- 56ffd61: `ubichill dev` の world.html で、mod を自分のサーバーの `/mods` から読むとき `Ubi.assets` が `ASSET_INVALID_PATH` で失敗していたのを直す。部屋の読み込み画面に、行き先のワールドのサムネイルを先に出す。
- 026f27e: 画面・エラー・`ubichill dev` の出力・文書で「部屋」と「インスタンス」が混ざっていたのを「インスタンス」にそろえる（型の `Instance` の読み）。入れないインスタンスの呼び方は「プライベートインスタンス」にそろえる。用語集 `GLOSSARY.md` を足す。連合のプロトコルの `rooms`・部屋の住所の形は変えない。
- 396d07d: ワールドを読む側（部屋・サーバー・ほかのサーバーのワールドを読むとき）は、この版が知らない本体の部品（`core:*`）と、本体の部品の知らない項目を断らずに残し、使わないようにする。新しい ubichill で部品を足しても、ワールドがこの版以降のサーバーで開けなくなることはない。書く側は今まで通り確かめる。エディタは確認の一覧に出し、`ubichill publish` は公開を止め、`ubichill dev` は警告を出す。部屋では、表示されない部品があることをコンソールに出す。core-components に、知らない項目を捨てて読む `readCoreData`・`readCoreComponentData` と、書く側で使う `unknownCoreComponentKeys` を足す。
- Updated dependencies [a50fc27]
- Updated dependencies [cc6767c]
- Updated dependencies [5fba65a]
- Updated dependencies [dabeae7]
- Updated dependencies [21b6db8]
- Updated dependencies [251f987]
- Updated dependencies [b33fa19]
- Updated dependencies [8788983]
- Updated dependencies [8806acb]
- Updated dependencies [6b10cf8]
- Updated dependencies [2a8df33]
- Updated dependencies [2a8df33]
- Updated dependencies [dccca47]
- Updated dependencies [dccca47]
- Updated dependencies [e3611a0]
- Updated dependencies [64af1db]
- Updated dependencies [b96babb]
- Updated dependencies [b96babb]
- Updated dependencies [026f27e]
- Updated dependencies [dbb02d9]
- Updated dependencies [26c5bbc]
- Updated dependencies [396d07d]
- Updated dependencies [1b1d1d1]
- Updated dependencies [4ca3146]
- Updated dependencies [15373c5]
- Updated dependencies [15373c5]
- Updated dependencies [15373c5]
- Updated dependencies [15373c5]
- Updated dependencies [15373c5]
- Updated dependencies [15373c5]
  - @ubichill/shared@1.18.0
  - @ubichill/loader@1.4.3

## 1.4.1

### Patch Changes

- ba0ec17: `ubichill build` と `ubichill verify` の検査を厳しくする。

  - `build` は `package.json` の `version` を x.y.z に限る（Host が受け付けない `1.0.0-beta.1` や、出力先の外に書き出す `../` を含む版で止める）。`index.json` の版の履歴は SemVer の順に並べる。
  - `export const config` をテンプレート文字列・定数・スプレッドなどで書いて静的に読めないときは、capabilities・dataFields などの宣言を取り込めないことを警告する（これまでは黙って落としていた）。文字列の `\x`・`\u`・数字・行の継続のエスケープは誤訳せず読めないものとして扱い、`\b`・`\f`・`\v` は JS と同じ文字に読む。
  - `verify` は、`lock.json` の無い版のディレクトリと、版のディレクトリが 1 つも無い出力を不合格にする（`build` は常に `lock.json` を書く）。

- ba0ec17: `ubichill init mod` の雛形に `src/env.d.ts`（Worker のグローバルの `Ubi` の型の宣言）を置き、`Ubi` を使うと `npm run build` の型チェックで落ちていたのを直す。`ubichill login` は Windows では `cmd` を通さず `explorer.exe` でブラウザを開き（URL の `&` で state が落ちていた）、サーバーが返す承認画面の URL はログイン先と同じオリジンの http(s) だけを開く（ログイン先が localhost なら、localhost の別のポートも開く）。
- ba0ec17: `ubichill dev` の画面（world.html）で、mod の不正な値 1 つで画面全体が止まらないようにする。

  - lock の `capabilities` に `constructor` などがあっても権限の判定が例外にならない
  - 型に合わない VNode（`props: null`・数値の `children`・深すぎる入れ子）でも、その mod の UI だけを空にして診断を出す
  - 初期化に失敗した Worker が入力のイベントを溜め続けない。後から起動した Worker に過去の入力を渡さない
  - Shadow DOM の中の入力欄で、入力中の文字・日本語の変換を古い VNode で戻さない。`textarea`・`select` にも値を入れる
  - mod の UI の画像は https（同じオリジンの http）・相対 URL・`data:image/` だけにし、参照元を送らない。`referrerpolicy` は mod に決めさせない

- ba0ec17: mod の取得と実行に上限を付ける（`ubichill dev` の画面と、lock を読む CLI の処理）。

  - mod の取得は manifest 1MiB・署名 64KiB・Worker 32MiB、時間は manifest と署名 15 秒・Worker 60 秒まで。超えた応答は読むのをやめる
  - lock の `version` は `x.y.z`、`workerUrl` は版のディレクトリの中の相対パス（`..`・絶対パス・`\`・`%`・クエリは不可）、`baseUrl` は http(s) でクエリ・フラグメント・認証情報なし。http の `baseUrl` は開発用の Host が自分のオリジンとして許すときだけ取りに行く
  - mod から Host へのコマンドは 1 tick 512 件まで、`Ubi.event.emit` の data はおよそ 64KiB まで。超えた分は捨てて診断を 1 回出す
  - 拒否の診断に mod が送ったコマンド名を入れない（名前を変えて診断の抑制を外させない）

- Updated dependencies [6b7e38d]
  - @ubichill/shared@1.17.1
  - @ubichill/loader@1.4.2

## 1.4.0

### Minor Changes

- 355c29d: mod に説明を書けるようにする。`package.json` の `ubichill.description`（500 文字まで。文字列でない・長すぎる説明は `ubichill build` で止める）を manifest の `description` に入れ、エディタの mod 管理の一覧と作品ページに出す。npm の `description` は読まない（名前が無いときに名前として使ってきたため、既存の mod の manifest は変わらない）。
- 84e07a3: mod に見た目の画像を同梱できるようにする。mod のサムネイル（`package.json` の `ubichill.thumbnail` → manifest の `thumbnail`）・Component の見た目（`config.thumbnail`）・プレハブの見た目（`prefabs/*.json` の `thumbnail`）は、どれも `assets/` 内の画像を指し、`assetIntegrity` で hash を固定する。`ubichill build` は参照先が `assets/` にあり、png・jpg・webp・avif・svg で 256 KB 以下かを確かめる。エディタは hash を確かめた画像だけを、アセット欄・Component の追加・mod 管理の一覧・作品ページに出す。
- 0d05e59: mod と ubichill の版を固定する。エディタは `latest` を書かず、既存の `latest` は保存時に lock の版へ固定する。`ubichill install world.yaml` は版を書いていない依存の最新版を取って world.yaml に固定し（以後の install では変えない。上げるのは `update`）、`update` も `latest` を版に書き換える。書き換えるのは版の行と `spec.requires` だけで、ほかの整形とコメントは変えない。ワールドは ubichill の版（`spec.requires.protocol`）を固定し、エディタの mod 管理の一覧で mod と同じく上げられる。古い版に固定したワールドはそのまま動かし、Host より新しい版のワールドだけ入る前とエディタで知らせる。Host のイメージは公開済みの mod の版を戻してからビルドし、一度公開した版を配り続ける。

### Patch Changes

- 9124fa9: README とコマンドの一覧の説明を、今のコマンド（init・search・prefab・作者参照の install など）に合わせる。
- 98a161e: `ubichill publish --public-url` は、公開済みの版を確かめるときに公開先が一時的なエラー（5xx・通信の失敗）を返したら、間をおいて 3 回までやり直す。GitHub Pages が反映中に返す 503 で公開が止まらないようにする。
- d5af9f4: `ubichill dev` の画面（world.html）に、Unity の Console のようなコンソールを付ける。読み込めなかった mod・mod のログ（`Ubi.log`・Worker の console・例外）・dev サーバーのビルドと参照の問題をコンソールに溜め、エラー・警告があるときだけ画面の下の端に最後の 1 件と件数を出す。左下に浮かせていた診断の表示はやめる。右上の dev の札のボタンからも開ける。
- f44d751: `ubichill publish <mods> --check-public` は、出力の一覧（`index.json`）に載っている mod だけを確かめてユーザーページに登録し、載っていない mod の登録を消す（配布物は残す）。登録の取り消し（`DELETE /api/v1/users/me/external-works`）は、登録と同じく CI の API トークンでもできる。
- Updated dependencies [84e07a3]
- Updated dependencies [0d05e59]
  - @ubichill/shared@1.17.0
  - @ubichill/loader@1.4.1

## 1.3.0

### Minor Changes

- 21923d9: 作者参照から分散配布の mod package を取得・追加できるようにし、作者固定の lock v2、package 内プレハブの配置・差分更新・Unpack、標準 Component の表示、作成用 CLI と作品ページ・検索を追加する。既存 lock を保存時に維持し、依存更新の失敗で YAML と lock が食い違わないようにする。DB は配布物や版履歴を保存せず、作者と mod ID ごとの登録ポインタを使う。

  エディタで更新先を取得できなかった場合は、古い lock で補わず変更を取りやめ、以前の依存と lock を維持する。

### Patch Changes

- Updated dependencies [21923d9]
- Updated dependencies [50a82bd]
- Updated dependencies [fc8a52b]
- Updated dependencies [72b1f61]
- Updated dependencies [b3c43ad]
- Updated dependencies [6e3ee64]
- Updated dependencies [5365069]
- Updated dependencies [8f0912b]
- Updated dependencies [88cd7db]
- Updated dependencies [6317b11]
  - @ubichill/shared@1.16.0
  - @ubichill/loader@1.4.0

## 1.2.1

### Patch Changes

- Updated dependencies [be9da67]
- Updated dependencies [86a3e4f]
- Updated dependencies [f8c52bb]
- Updated dependencies [2a500f2]
- Updated dependencies [833415f]
  - @ubichill/shared@1.15.0
  - @ubichill/loader@1.3.9

## 1.2.0

### Patch Changes

- Updated dependencies [6ba0785]
- Updated dependencies [787dfc4]
- Updated dependencies [4424709]
  - @ubichill/shared@1.14.0
  - @ubichill/loader@1.3.8

## 1.1.1

### Patch Changes

- Updated dependencies [d6764be]
- Updated dependencies [890dd1d]
  - @ubichill/shared@1.13.0
  - @ubichill/loader@1.3.7

## 1.1.0

### Minor Changes

- abbb4db: Component 同士を、階層の形ではなく**型付きの参照**で配線できるようにした（#191）。

  - SDK: `dataFields` の `entityRef` / `entityRefArray` に `component`（参照先が持つべき Component 型）と `required` を足した。`Ubi.event.emit(type, data, { ref: '<フィールド名>' })` で、ワールド作者が指した Entity のその型の Component にだけ届く。`scope: 'referrers'` で、参照で自分を指している Component に返せる。`EmitOptions`（`{ scope, targetType? }`）は interface のまま残し、参照で送るときの `RefEmitOptions`（`{ ref, targetType? }`）を足した。`emit` はどちらか一方を受ける（両方・どちらも無しは型で弾く）。既存の `scope` の意味は変えていない。
  - SDK: 古い Host は `ref`・`scope: 'referrers'` をエラーにせず捨てるので、プロトコルの版（`PROTOCOL_VERSION`）を 6 に上げ、`Ubi.runtime.supports('event:ref')`（と `core:media` の描画先の `'media:surface'`）で確かめられるようにした。
  - SDK: 参照フィールドの `access` で許す読み書きは、`component` を宣言していれば参照先のその型の Component だけ。`default` は World Editor で Component を足したときに data へ書く初期値で、data に無いときの代わりにはならない。
  - shared: 参照の解決と検査（`resolveRefs`・`findReferenceProblems`・`describeReferenceProblem`）。World Editor・`ubichill dev`・Host の配送が同じ判定を使う。mod の manifest の検証は `component`・`required` を受け付ける。
  - CLI: `ubichill dev` が毎回のビルドで参照の問題（未設定の必須参照・無い Entity・型の違う Entity）を検査し、ターミナルと dev パネルの診断（`DevFailure` の `kind: 'reference'`）に出す（止めはしない）。合成ワールドは合成の結果が変わったら部屋を作り直す（参照を足しただけでも配線し直す）。`world.yaml` が無いときに合成するワールドでは、型を宣言した参照をその型を置いた Entity に配線しておく。

- 4b24568: 端末への出力を作り直す（絵文字をやめ、Vite / Next.js と同じく `✓` 成功・`✗` 失敗・`!` 注意・`➜` 次にすること、TTY のときだけ色。`NO_COLOR` / `FORCE_COLOR` に従う）。

  - `ubichill dev`: 起動の途中は mod ごとのビルドの行、起動し終えたら最後に URL の案内（`ready in`）を出す。以降は時刻・`[dev]` / `[build]` / `[instance]`・結果の 1 行。ビルドの失敗は mod の名前と esbuild のコードの抜き出し、ワールドの失敗は直し方を添える。
  - `ubichill dev` は既定で手元（127.0.0.1）だけで待ち受ける。`--host`（全部の口）/ `--host=<addr>` で LAN に公開し、そのオリジンを Go にも許す。
  - 全体の `--debug`（`UBICHILL_DEBUG=1` と同じ）: 判断・時間・HTTP の要求・Go の info / debug のログを出し、失敗にスタックトレースを付ける。ふだんの失敗はメッセージと直し方だけ。
  - `ubichill dev` は Go を `--log-format=json` で起動し、JSON の行を `[instance]` の行にする（ふだんは warn / error だけ）。
  - backend・db（migrate）のログは 1 件 1 行（本番は ISO 時刻・level・色なし、スタックの改行は `\n`）。

- abbb4db: 組み込み Component `core:media`（動画を描く場所。Unity の MeshRenderer に当たる）を足した（#191）。

  - ワールドに `core:media` を置き、mod は参照フィールド `{ type: 'entityRef', component: 'core:media' }` でそれを指す。フィールドの名前を `Ubi.media.*` の targetId に使うと、`<video>` は参照先の Entity の位置・大きさで描かれる。URL の許可・同期・状態はその mod のもの。動画を出すだけの Worker を別に作らなくてよい。
  - `data` は `fit`（`contain` / `cover`）だけ。何を再生するかは持たない（未知のキーは検証で落ちる）。クライアントからは作成・変更できない（ほかの `core:*` と同じ）。
  - 1 つの動画面に出力できるのは 1 つ（Component のインスタンス × `core:media` を指す `entityRef`）。2 つ以上が指す面・`core:media` を 2 つ持つ Entity には誰の動画も描かず、World Editor（Hierarchy・Inspector）と `ubichill dev` が知らせる。判定は shared の `findMediaConflicts`（描いてよい出力は `owners`）。
  - 描けるのはワールド定義に置いた Component の出力だけ。部屋の中で作られた Component は面を指しても描かず、競合にも数えない（参加者が面を指す Component を作って動画を消せないように）。
  - `entityRefArray` は `core:media` を指しても描画先にならない。`mediaTargets` と同じ名前の `core:media` の参照はビルドで止める（CLI）。
  - `CORE_COMPONENT_TYPES.media` を足した。

- abbb4db: 組み込み Component `core:ui` を足した（#191）。ワールド作者が HTML 風の UI データ（`markup`）を書くと、Host が mod の UI と同じ描画（Shadow DOM・タグと属性の許可リスト・URL と style の検査）で描く。mod を作らずに看板・説明・リンクを置ける。

  - `script`・`style`・`template`・`iframe` などは中身ごと、`on*` 属性・コメントは解析で捨てる。使えないタグ（`b`・`center` など）はタグだけ外して中身を描く。要素名でない `<` は文字として描く。
  - リンクと画像は https だけ（画像は `data:image/` も可）。画像は参照元を送らない（`referrerpolicy` は `no-referrer` に固定）。mod の UI の規則は変えていない。
  - 解析は文字数に比例する時間で終わる（壊れた入力でも読み直さない）。入れ子は 32 段・要素は 2000 個まで。
  - `markup` は 2 万文字まで。未知のキーは検証で落ちる。クライアントからは作成・変更できない（ほかの `core:*` と同じ）。
  - 押したときの動きはまだ無い。`button`・`input` などは描くが押しても何も起きないので、World Editor の Inspector が「未対応」と知らせる（捨てた `on*` 属性・`script`・タグを外した要素・https でない URL・上限を超えた部分も同じ欄で知らせる）。
  - `CORE_COMPONENT_TYPES.ui` を足した。

- 04d9050: `ubichill build` が `config.dataOnly: true` の Component を、Worker を持たないデータ専用の Component として manifest に載せるようにした（バンドルせず、lock の components にも、置ける Component の一覧（`index.json` の `components`）にも載せない）。これまで `dataOnly` は型にあるだけでビルドが読んでおらず、mod が spawn するデータ（pen の `pen:stroke` など）を Worker として扱っていた。`ubichill dev` が `world.yaml` の無いときに合成するワールドにも data-only の型は置かない。manifest のスキーマに `dataOnly` を足した。

  `dataOnly` を書いた Component の `export const config` をリテラルとして読めない（テンプレート文字列・定数・スプレッドを使っている）と、ビルドを止めてそう知らせる。これまでなら黙って Worker として bundle され、spawn した Entity ごとに Worker が起動していた。

### Patch Changes

- 410b271: `ubichill dev` の画面で、mod が実行中に作るデータだけの entity（pen の `pen:stroke` など）に「mod のファイルを取得できません」と警告を出さない。
- cd7f158: npm 版（`ubichill`）を使う mod のバンドルに、使っていない SDK の実装（`UbiSDK` 本体など）が入らないようにした。これまでは `CORE_COMPONENT_TYPES` を 1 つ import するだけで minify 後に約 32KB 増えていた。`UbiSDK.FETCH_RPC_TIMEOUT_MS` は static フィールドから getter に変わる（読み取れる値は同じ。代入はできなくなる）。

  あわせて、`ubichill build` が自動で見つける権限が正しくなる。これまでは SDK の本体がバンドルに入ると、その中の文字列に反応して、使っていない `scene:read`・`scene:update` まで付いていた。新しい SDK で作り直した mod が、この誤検出に頼って scene の API を使っていた（`Ubi` を分割代入や別名で使うなど）なら、`export const config` の `capabilities` に書く。`FETCH_LIMITS.defaultMaxBytes`・`maxBytes` の型は `number` から値そのもののリテラル型になる（他の項目と同じ）。`@ubichill/cli` は同梱する `world.html` と shared の定数が同じ変更を含むので版を上げる。

- Updated dependencies [abbb4db]
- Updated dependencies [abbb4db]
- Updated dependencies [abbb4db]
- Updated dependencies [04d9050]
- Updated dependencies [04d9050]
  - @ubichill/shared@1.12.0
  - @ubichill/loader@1.3.6

## 1.0.1

### Patch Changes

- 3777e11: `ubichill dev` を videoplayer・chillwa で使ってみて分かった点を直す。

  - world.yaml が無いときに合成するワールドを、実際のワールドと同じ形（mod ごとの親の下に Component を 1 つずつ）にし、`defaultTransform` の位置に置く。`scope: 'siblings'` のイベントが届くようになる。
  - ワールドだけのリポジトリ（`src/` が無い）でも `ubichill dev worlds/x.yaml` で動く。
  - Ctrl+C（`npm run dev` / `npx` が SIGINT を転送して 2 回届く）や、ポートが使用中で起動できないとき、どこかで捕まらない例外が出て落ちるときも Go が残らない。
  - 署名の無い手元の mod の署名ファイルを 204 で返す（ブラウザのコンソールに 404 を出さない）。
  - dev の状態表示を右上の小さな札にする（上端の帯が `overlay: top-left` の HUD を隠していた）。
  - 取れない mod の診断に、手元に無いのか `source.url` から取れないのかを出す。
  - 手元でビルドした mod は `source.url` が書いてあっても手元を使う（作業中のコードが動かなかった）。手元に無い mod は world.yaml の横の `.lock.json` の版（本番と同じ）を使い、外へ取りに行くのはワールドを作り直すときだけにする。
  - 診断を「今の失敗の一覧」として送る。起動直後の失敗が画面に出ない・壊して元に戻しても診断が残る、を直す。
  - ポートを先に開く（使用中ならビルドの前に分かる）。
  - 合成ワールドの entity の id が別の mod の親と子でぶつからない。画面固定の Component は x/y が無くても画面の角に置く。
  - Go が起動し直したあとの部屋の作り直しに失敗しても node が落ちず、ビルドの診断と並べて出し、次のビルドで部屋を作り直す。

## 1.0.0

### Major Changes

- 24578ca: CLI を `ubichill` から分け、`@ubichill/cli` として公開する。`ubichill` は mod が import する SDK だけになり、bin と `esbuild`・`yaml` への依存が無くなる（mod 開発者は `npm i ubichill` に加えて `npm i -D @ubichill/cli` を入れる。`ubichill` コマンドの名前と使い方は変わらない）。

### Minor Changes

- 24578ca: `ubichill dev`: 手元の mod を本番と同じ Go のインスタンスサーバーと `world.html` で動かす開発サーバー。Docker・DB・Go のツールチェーンは要らない。保存すると世代（lock・manifest・Worker・asset）を切り替えてページを読み直し、ビルドに失敗したら前の世代が動き続ける。
- 24578ca: ワールド定義の検証・写像（`definitionToResolved`）と、Go のインスタンスサーバーに渡す定義を作る `toInstanceDefinition` を `@ubichill/shared` に置き、backend と CLI が同じ変換を使う。`ubichill world build <world.yaml>` で、手元のワールドから `ubichill-instance --world` 用の定義 JSON を作れる。
- 24578ca: Go のインスタンスサーバー（`ubichill-instance`）を npm のプラットフォーム別パッケージ `@ubichill/instance-<os>-<cpu>` で配り、`@ubichill/cli` の optionalDependencies に入れる（macOS arm64/x64・Linux x64/arm64・Windows x64）。

### Patch Changes

- Updated dependencies [24578ca]
- Updated dependencies [b4c63fa]
- Updated dependencies [24578ca]
  - @ubichill/shared@1.11.0
  - @ubichill/loader@1.3.5
