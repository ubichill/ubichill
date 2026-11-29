# @ubichill/cli

[ubichill](https://github.com/ubichill/ubichill) の mod・ワールドを作る人のためのコマンド（`ubichill`）。
mod が import する SDK は別パッケージ [`ubichill`](https://www.npmjs.com/package/ubichill) で、こちらは
ビルド・固定・検証・署名・公開だけを持つ。

```bash
npm install ubichill            # mod が import する SDK（依存なし）
npm install -D @ubichill/cli    # このコマンド（Go のインスタンスサーバーも入る）
npx ubichill dev                # 手元の mod を、本番と同じ Go のインスタンスサーバーで動かす
```

```json
{
    "dependencies": { "ubichill": "^4" },
    "devDependencies": { "@ubichill/cli": "^1", "typescript": "^5" },
    "scripts": {
        "dev": "ubichill dev",
        "typecheck": "tsc --noEmit",
        "build": "npm run typecheck && ubichill build"
    }
}
```

## `ubichill dev`

```bash
ubichill dev [world.yaml] [--port=3333] [--host[=<addr>]] [--mods-dir=<dir>] [--max-users=<n>] [--debug]
```

Docker・DB・Go のツールチェーンは要らない。`http://localhost:3333/` を開くと、本番と同じ画面（`world.html`）と同じ判定
（lock の照合・権限・Go のロックと上限）で mod が動く。複数のタブ・ブラウザで同期する。

起動の途中は mod ごとのビルドの行を出し、起動し終えたら最後に URL の案内を出す。以降は 1 件 1 行で、
時刻・出どころ（`[dev]` 世代とインスタンス・`[build]` mod のビルド・`[instance]` Go）・結果を出す。画面は消さない。

```
14:02:11 [build] ✓ pen  15 ms
14:02:11 [dev] ✓ 世代 dfab882d-1 を作りました  22 ms  インスタンス dev-dfab882d-1

  ubichill dev  v1.1.0  ready in 447 ms

  ➜  Local:   http://localhost:3333/
  ➜  Network: --host を付けると LAN に公開します
  ➜  World:   mod から合成したワールド  (mod 1・手元 1)
  ➜  Debug:   --debug でログを詳しく

14:02:30 [build] ✓ pen を作り直しました  41 ms  世代 dfab882d-2
14:02:41 [build] ✗ pen のビルドに失敗しました  直して保存するとビルドし直します
                   ✘ [ERROR] Unexpected ";"
                       src/tray.worker.tsx:119:15: ...
```

- **待ち受け**: 既定は手元（`127.0.0.1`）だけ。`--host` で全部の口に開き、LAN の URL を `Network:` に並べる
  （スマートフォンなど別の端末から試すとき）。`--host=<addr>` はその口だけ。案内した URL のオリジンは Go の接続の検査にも通す。

- **ワールド**: 引数か `./world.yaml`。無ければ、手元の mod ごとに親の entity を 1 つ作り、その子に Component を 1 つずつ
  （`export const config` の `defaultTransform` の位置で）置いたワールドを合成する。
- **mod**: `mods/`（か `--mods-dir`）があればその下の各 mod、無ければ cwd（`package.json` と `src/` があるとき）。
  ワールドだけのリポジトリ（`src/` が無い）でも `ubichill dev worlds/x.yaml` で動く。
- **手元に無い mod**: world.yaml の横の `.lock.json` にあればその版（本番と同じ）、無ければ `dependencies[].source.url` から取る。
  手元でビルドした mod は `source.url` が書いてあっても手元を使う。lock を書き直す（`ubichill install`）とインスタンスを作り直す。
- **保存すると**: その mod だけビルドし直し、全部そろったら「世代」（lock・manifest・Worker・asset）を切り替えて、
  開いているページを読み直す。entity と共有状態は Go にあるので残る（消えるのは Worker の中のローカルな状態だけ）。
  ビルドに失敗したら前の世代が動き続け、失敗は画面の診断に出る（直せば消える。後から開いたタブにも出る）。
- **`world.yaml` を変えると**: 新しいインスタンスを作ってから切り替える（配置は初期状態に戻る）。Go が定義を断ったら前のインスタンスのまま。
- **ワールドに含めた素材**（`asset:<パス>`）: 隣の `<名前>.assets/` を dev サーバーが配る。`spec.assets` は手元のファイルで埋めて動かすので
  `ubichill install` の前でも試せる（YAML は書き換えず、食い違いは警告する）。素材を変えるとインスタンスを作り直して読み直す。
  画面の「インスタンスを作り直す」も同じ。
- **署名**: 手元のビルドは署名が無いので「署名なし・ローカル」として動かす。lock の照合・権限の確認は本番と同じ。
- mod の外の共有コードも、import していれば監視する（その mod をビルドし直す）。
- Go のバイナリは `@ubichill/instance-<os>-<cpu>` から探す。自分でビルドしたものを使うなら `UBICHILL_INSTANCE_BIN=<path>`。
- **Go のログ**: Go は JSON の行（`--log-format=json`）で書き、dev サーバーが `[instance]` の行にする。ふだんは注意（warn）と失敗（error）
  だけ、`--debug` では info・debug も出す。JSON でない行（panic など）はいつもそのまま出す。

`@ubichill/cli` は Go のインスタンスサーバー（`ubichill-instance`）を optionalDependencies で持つ
（`@ubichill/instance-<os>-<cpu>`。macOS arm64/x64・Linux x64/arm64・Windows x64 のうち合う 1 つだけが入る）。
CI で `build` しか使わないなら `npm install --omit=optional` で外せる。

## 調べるとき（`--debug`）

どのコマンドにも `--debug` を付けられる（環境変数 `UBICHILL_DEBUG=1` と同じ）。

- ふだんの失敗はメッセージ・原因・直し方（`➜`）だけを出す。`--debug` ではスタックトレースも出す
- `build`: Component ごとの esbuild の時間、lock の中身の数
- `dev`: 変わったファイルとそれで何をするか（どの mod をビルドするか・インスタンスを作り直すか）、mod ごとのビルドの時間、
  使った Go のバイナリと引数、HTTP の要求ごとの行（`[http] GET /... 200  3 ms`）、Go の info・debug のログ

出力は TTY のときだけ色を付ける。`NO_COLOR=1` で消し、`FORCE_COLOR=1` でパイプでも付ける。記号は `✓`（成功）・`✗`（失敗）・
`!`（注意）・`➜`（次にすること）で、Unicode を描けない端末（Windows の古いコンソール）では `√`・`×`・`!`・`>` にする。

## コマンド

```bash
ubichill init    mod|world <名前>
ubichill build   [--mods-dir=<dir>] [--public-mods-dir=<dir>] [--dist-dir=<dir>] [--registry-url=<url>] [--layout=registry]
ubichill install @<作者>@<サーバー>/<mod>[@<版>] | <作品ページの URL> [--world=<world.yaml>] [--accept-capabilities]
ubichill install <world.yaml> [--mods-dir=<dir>] [--base-url=<url>] [--out=<path>] [--check] [--require-asset-files] [--accept-capabilities]
ubichill update  <world.yaml> [<modName>] [--mods-dir=<dir>] [--out=<path>] [--require-asset-files] [--accept-capabilities]
ubichill search  <名前> [--server=<url>]
ubichill prefab  add <mod>/<プレハブ> | update <Entity ID> [--apply] | unpack <Entity ID> [--world=<world.yaml>] [--mods-dir=<dir>]
ubichill verify  [--dist-dir=<dir>] [--require-signatures]
ubichill verify  <world.yaml> [--require-asset-files]
ubichill login   [--server=<url>] [--device] [--name=<表示名>] [--no-browser]
ubichill logout  [--server=<url>]
ubichill whoami  [--server=<url>]
ubichill ci create --name=<表示名> [--server=<url>] [--device]
ubichill publish <world.yaml>... [--server=<url>] [--out=<dir>] [--public-url=<url>] [--require-registration] [--no-install] [--accept-capabilities]
ubichill publish <mods のビルド出力>... [--server=<url>] [--public-url=<url>] [--check-public] [--require-registration]
ubichill world build <world.yaml> [--id=<instanceId>] [--max-users=<n>] [--world-url=<url>] [--out=<path>]
```

- **`build`**: `src/**/*.worker.ts(x)` のうち `export const config` を持つファイルを Component
  として esbuild でバンドルする。id/name/version は `package.json` から、Component ごとの
  メタデータ（`watchScope`/`dataFields`/`capabilities` 等）は各 Worker ファイル内の
  `export const config` から取得する。出力ごとに `manifest.json`（ランタイム用）と
  `lock.json`（バイト列の Subresource Integrity + capability 天井）を生成する。
  - **単一 mod（既定・外部リポジトリでの標準フロー）**: `mods/` ディレクトリが存在しない場合、
    cwd 自体を 1 つの mod のルートとみなし、従来どおり `<cwd>/dist` にビルドする。
    `--layout=registry` を指定すると `dist/<modId>` と `dist/index.json` に出力し、dist全体を配布基点へ置ける。
  - **モノレポの一括ビルド**: cwd に `mods/` ディレクトリがある場合、または `--mods-dir=<dir>` を
    明示した場合は、その配下の各サブディレクトリを個別の mod として一括ビルドする。既定の出力先は
    `--dist-dir`/`--public-mods-dir` ともに `<cwd>/dist/mods`。
  - **バージョン履歴 (`index.json` の `versions`)**: World Editor の「mod のバージョンを選ぶ」
    ドロップダウンは `index.json` の `versions` 配列から選択肢を作る。`package.json` の `"homepage"` を
    公開先の registry URL（例: GitHub Pages の `https://<user>.github.io/<repo>/`）にしておくと、`build` が
    ビルド前に `<homepage>/index.json` を取得して履歴を補う。`--registry-url=<url>` で明示もできる。
    取得に失敗しても（未公開・オフライン等）ビルド自体は失敗しない。
- **`verify`**: `build` の出力を fail-closed で再検証する。`lock.json` の integrity が
  実際に配布するバイト列と一致するかを独立に再計算して突き合わせ、ズレていれば非ゼロ終了する。
  作者署名（`lock.sig.json`）があれば今の lock に対して有効かも調べ、`--require-signatures` で署名の無い mod も不合格にする。
  `verify <world.yaml>` は、兄弟の `.sig.json` が今の `world.yaml` と `.lock.json` に対して有効か調べる。
  隣の `<名前>.assets/` の素材が `spec.assets` のハッシュと合うかも調べる。
- **`install`**: ワールド定義（YAML）が参照する mod の `lock.json` 断片を集約し、
  兄弟ファイル `<world>.lock.json` に書き出す。Host はこのロックで mod の完全性（hash 固定 + 権限天井）を強制する。
  - 外部配布するワールドでは、各 dependency の `source.url` に mod レジストリ URL を書く。
    その場合は `ubichill install world.yaml` だけでよく、`--base-url` は不要。
  - `--base-url` は、URL を持たない複数 dependency を同じ HTTP レジストリから取得する場合の
    一括 fallback。`--mods-dir` はローカルの mod を同時開発する場合の fallback。
  - lock を取得できない dependency が 1 つでもあれば、不完全な lock を書かず非ゼロ終了する。
  - ワールドに含めた素材: 素材を `<名前>.assets/`（`worlds/x.yaml` なら `worlds/x.assets/`）に置き、`asset:hill.svg` のように参照する。
    `install`（と `update`）が参照している素材のハッシュを `spec.assets` に、使う機能に合った `apiVersion` を YAML に書く
    （ほかの整形とコメントは残す）。ファイルが無ければ失敗し、`--check` は書き直していない YAML を落とす。
    エディタで上げた素材（パスが `<hash>.webp` などのドライブのファイル名）は手元に無くても名前のハッシュを使うが、
    `--require-asset-files` を付けるとファイルを求める（`verify` も同じ）。
    `install @作者/mod`・`prefab` は、参照を書いただけで `spec.assets` がまだのワールドを断るので、先に `ubichill install <world.yaml>` を実行する。
- **`login` / `publish`**: ワールド・mod を作者アカウントで署名して公開する。
  - `login` はブラウザで承認して、この端末を「公開環境」にする（鍵はこの端末だけにあり、サーバーには公開鍵だけが登録される）。
    ブラウザを開けない環境では `--device` で、表示したコードを別の端末で承認する。認証情報は
    `~/.config/ubichill/credentials.json`（0600）に保存する。
  - `publish <world.yaml>` は mod の固定（`install`）・作者アカウント付きの署名・公開を一度に行う。
    `--out=<dir>` なら GitHub Pages など外部に置く `world.yaml` / `.lock.json` / `.sig.json` と、素材（`<名前>.assets/`）を書き出す。
    本体が配れる素材はエディタで上げたものだけなので、手元の素材を含むワールドは `--out` で外部に置く。
  - `publish <ビルド出力>` は mod の配布物に `v<version>/lock.sig.json` を書き出す（mod はサーバーへ送らない）。
    Host は作者署名を確認できた mod だけを実行する。
  - `--public-url=<url> --check-public` を渡すと、配置先で内容と署名を確認してから作者のサーバーへ登録される。配置前の署名だけでは既存登録を切り替えない。
  - 登録に失敗しても、既定では警告だけで成功（終了コード 0）で終わる。`--require-registration` を付けると、登録できない作品があれば
    失敗で終わる。やり直しても通らない失敗（上限・権限・形）は終了コード 2、やり直せば通るかもしれない失敗（サーバーから公開先が
    まだ見えない・作者の確認待ち・5xx・通信）と公開先の確認の失敗は 1。CI は 1 のときだけ待ってやり直せる。
- **`dev`**: 上の「`ubichill dev`」。
- **`world build`**: 手元の `world.yaml` と兄弟の `.lock.json` から、Go のインスタンスサーバー（`ubichill-instance`）に
  渡す定義 JSON を作る。本体がインスタンスを作るときと同じ変換なので、`ubichill-instance --guests --world=<出力>` で
  起動したインスタンスは本体と同じ初期状態を持つ。`--id` は省略時 `metadata.name`、`--max-users` は省略時ワールドの定員の上限。
  lock に無い mod を参照していれば失敗する（先に `ubichill install`）。`--world-url` はワールドを配る URL で、
  ワールドに含めた素材（`asset:<パス>`）の URL をその隣の `<名前>.assets/` から決める（省略時は手元のファイルの URL）。

## CI から公開する

手元で `ubichill ci create --name="GitHub Actions: owner/repo"` を実行してブラウザで承認すると、
CI 用の公開環境の認証情報（1 本の文字列）が表示される。CI の Secret `UBICHILL_CREDENTIALS` に入れて `publish` する。

CI の新しいチェックアウトで `build` すると、dist には今の版しか入らない。その dist で配布先を丸ごと置き換えると
以前の `v<version>/` が消え、その版に固定したワールドが読めなくなる。配布先には足すだけにする。
GitHub Pages なら、`gh-pages` ブランチへ既存のファイルを残して足す方法（下の例）が簡単。
`actions/deploy-pages` はサイト全体を置き換えるので、使うなら以前に置いたファイルを先に dist へ戻す。
`ubichill init` の雛形には、この流れの `.github/workflows/pages.yml`（Action は commit の SHA で固定）と、有効にする手順の README が入っている。

```yaml
# mod のリポジトリの公開ワークフロー（抜粋）。雛形の npm run build（--layout=registry）の出力を
# https://<user>.github.io/<repo>/ に置く例。単体の既定の build の出力を置くなら、置いた場所が
# <public-url>/<modId>/ になるように --public-url を決める（リポジトリ名が mod ID なら https://<user>.github.io）。
    permissions:
      contents: write
    env:
      PUBLIC_URL: https://<user>.github.io/<repo>
      UBICHILL_CREDENTIALS: ${{ secrets.UBICHILL_CREDENTIALS }}
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
      - run: npm ci
      - run: npm run build
      # 署名する。配布先に同じ版の別の内容があればここで失敗する
      - run: npx ubichill publish dist --public-url=$PUBLIC_URL
      - run: npx ubichill verify --dist-dir=dist --require-signatures
      # 既存のファイルを消さずに足す（以前の版を残す）
      - uses: peaceiris/actions-gh-pages@84c30a85c19949d7eee79c4ff27748b70285e453 # v4.1.0
        with:
          github_token: ${{ secrets.GITHUB_TOKEN }}
          publish_dir: ./dist
          keep_files: true
      # 配置した内容と署名を確かめてから、作者のサーバーのカタログに登録する（登録できなければ失敗にする）
      - run: npx ubichill publish dist --public-url=$PUBLIC_URL --check-public --require-registration
```

Pages への反映より先に `--check-public` が走ると、取得に失敗して終了コード 1 で終わる（登録はしない）。反映を待って再実行する。
カタログへの登録が失敗すると、`--require-registration` があれば終了コード 2（一時的な失敗は 1）、無ければ警告だけで成功（終了コード 0）で終わる。

## 型チェックを `build` の前段に入れる

`ubichill build` は esbuild で bundle するだけで型チェックは行わない。`import` 先の
パッケージ名間違いや `ComponentConfig` のフィールド名間違いは、放置すると esbuild の
bundle エラーとしてしか出てこず、原因が分かりにくい。`typescript` を devDependency に入れ、
`build` の前に `tsc --noEmit` を挟む（冒頭の `package.json`）。

`tsconfig.json` の `target`/`lib` は `ubichill build` が esbuild に渡す `target: 'es2022'`
と合わせておく。`jsxImportSource` は `ubichill`（SDK の公開名）にする。

## ライセンス

MIT。ubichill 本体（Host/backend/frontend、AGPL-3.0-only）とは別ライセンス。

## 作者参照とプレハブ

`ubichill init mod <名前>` / `ubichill init world <名前>` で雛形を作れる。
`install @作者@サーバー/mod@1.2.3 --world=world.yaml` は作者署名・manifest hash を確かめて依存を追加する。
`search <名前> --server=https://ubichill.com` は指定サーバーの公開作品を検索する。

単体の `build` は従来の `dist/v<version>/…` を維持する。配布基点に置く `dist/<modId>/v<version>/…` は `--layout=registry` で明示する（新しいmodの雛形で使用）。
`install world.yaml` は lock を再生成し、再ビルドを取り込む。版を書いていない依存は最新版を取って world.yaml に固定する（以後の install では版を変えない。上げるのは update）。通常の保存・ワールド公開は既存lockを保つ。
`update world.yaml <mod>` は対象以外を保ち、古いlatestを理由に版を戻さない。install・updateとも既存packageの権限追加には `--accept-capabilities` が必要。

`prefabs/*.json` に package の構成を同梱できる。
`prefab add <mod/名前> --world=world.yaml` で配置し、`prefab update <Entity ID>` で差分を確認、`--apply` で適用する。
`prefab unpack <Entity ID>` で関連を外す。ファイル構造・公開手順は [MOD.md](../../docs/MOD.md) を参照。

配布後に `publish dist --public-url=<基点> --check-public` で実際の配布先を検証する。
過去の版は配布先に残す。同じ版の内容差し替えは公開前の検査で拒否する。
