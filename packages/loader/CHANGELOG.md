# @ubichill/loader

## 1.5.0

### Minor Changes

- 8e08e91: ワールドに含めた素材（`asset:<パス>`・`<名前>.assets/`）に対応する。`ubichill install`・`update` は素材のファイルからハッシュを計算して `spec.assets` と `apiVersion` を書き（`--check` は食い違いで落ちる）、`verify` は素材の中身も確かめる。`--require-asset-files` を付けると、ドライブのファイル名の素材も手元のファイルを要る（本体のリポジトリのワールド用。`install`・`update`・`verify`）。`publish --out` は素材も書き出し、本体への公開は本体が配れない素材（エディタで上げたもの以外）を含むワールドを断る。`dev` は素材を配り（world.yaml の無いときも、奥の層の Component があれば v1alpha2 で作る）、`world build` は `--world-url` で素材の URL を決められる。`prefab add` は奥の層のプレハブを置くと版を上げ、`install @作者/mod`・`prefab` は素材の参照を書いただけのワールドに `ubichill install` の案内を出す。

### Patch Changes

- Updated dependencies [dec83b2]
- Updated dependencies [c5b4a31]
- Updated dependencies [d9c698f]
- Updated dependencies [d9c698f]
- Updated dependencies [2ce0b7d]
- Updated dependencies [cfbb0cd]
- Updated dependencies [8e08e91]
- Updated dependencies [5f1c55e]
  - @ubichill/shared@1.19.0

## 1.4.3

### Patch Changes

- 21b6db8: 公式ワールド（弾幕）をゲームにする。mod danmaku を 2.0.0 に上げる（壁 `danmaku:wall` を消すので major）。敵 `danmaku:enemy`（Worker を持たず設定だけ。現れる・去る秒、動き方、撃ち方 radial・spiral・aimed・rain）を遊ぶ範囲 `danmaku:canvas` の中に置くと、範囲がステージとして動かす。自機は範囲から出られず、HP・被弾後の無敵・撃墜と復活を持つ。部屋で共有するのはラウンドと始まった時刻と各自のダメージだけで、敵と弾は各クライアントが時刻から計算する。弾幕ワールドの結合テスト（loader）を壁からステージの確認に書き換える。ワールドのエディタは、設定欄（dataFields）を持つデータ専用の Component を置けるようにする（敵を置いて設定するため）。自機の弾と敵・敵の弾と自機の当たりは、移動後の位置だけでなく前のフレームからの線分（相手から見た動き）で見る（速い弾がフレームの間に相手を通り抜けても当たる）。各自のダメージは、乗っている自機の Entity（乗っている人しか書けない）に、その自機で与えた分として書き、範囲はこのラウンドの分を自機ごとに足す（同時に撃っても書き込みが消し合わず、遊んだ人が増えても Entity が大きくなり続けない）。1 つの記録が上限を超えないよう、範囲で動かす敵の数を記録の大きさで決める。ダメージは当たるたびでなく 150ms ごとにまとめて書く（その分で倒れる敵がいればすぐ書く）。敵の弾と自機の当たりは、前のフレームの時刻から今までの線分で見る（0.1 秒より長いフレームでも通り抜けない。最後の 0.25 秒まで）。自機から降りたら、飛んでいる自分の弾を消す（記録する自機が無い当たりで、敵が倒れて見えてから戻らないように）。
- Updated dependencies [a50fc27]
- Updated dependencies [cc6767c]
- Updated dependencies [5fba65a]
- Updated dependencies [dabeae7]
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

## 1.4.2

### Patch Changes

- Updated dependencies [6b7e38d]
  - @ubichill/shared@1.17.1

## 1.4.1

### Patch Changes

- Updated dependencies [84e07a3]
- Updated dependencies [0d05e59]
  - @ubichill/shared@1.17.0

## 1.4.0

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

## 1.3.9

### Patch Changes

- Updated dependencies [be9da67]
- Updated dependencies [86a3e4f]
- Updated dependencies [f8c52bb]
- Updated dependencies [2a500f2]
- Updated dependencies [833415f]
  - @ubichill/shared@1.15.0

## 1.3.8

### Patch Changes

- Updated dependencies [6ba0785]
- Updated dependencies [787dfc4]
- Updated dependencies [4424709]
  - @ubichill/shared@1.14.0

## 1.3.7

### Patch Changes

- Updated dependencies [d6764be]
- Updated dependencies [890dd1d]
  - @ubichill/shared@1.13.0

## 1.3.6

### Patch Changes

- Updated dependencies [abbb4db]
- Updated dependencies [abbb4db]
- Updated dependencies [abbb4db]
- Updated dependencies [04d9050]
- Updated dependencies [04d9050]
  - @ubichill/shared@1.12.0

## 1.3.5

### Patch Changes

- 24578ca: CLI を `ubichill` から分け、`@ubichill/cli` として公開する。`ubichill` は mod が import する SDK だけになり、bin と `esbuild`・`yaml` への依存が無くなる（mod 開発者は `npm i ubichill` に加えて `npm i -D @ubichill/cli` を入れる。`ubichill` コマンドの名前と使い方は変わらない）。
- Updated dependencies [24578ca]
- Updated dependencies [b4c63fa]
- Updated dependencies [24578ca]
  - @ubichill/shared@1.11.0

## 1.3.4

### Patch Changes

- Updated dependencies [d7850d7]
  - @ubichill/shared@1.10.0

## 1.3.3

### Patch Changes

- Updated dependencies [70b6047]
- Updated dependencies [c0164c3]
- Updated dependencies [db4057f]
- Updated dependencies [319eb74]
- Updated dependencies [f942349]
- Updated dependencies [4afeacc]
- Updated dependencies [0030710]
- Updated dependencies [ac490dd]
  - @ubichill/shared@1.9.1

## 1.3.2

### Patch Changes

- Updated dependencies [902a24c]
- Updated dependencies [a5d6f3a]
- Updated dependencies [9d7c2d9]
- Updated dependencies [18142c5]
- Updated dependencies [b802a3c]
  - @ubichill/shared@1.9.0

## 1.3.1

### Patch Changes

- Updated dependencies [c6cba3a]
  - @ubichill/shared@1.8.0

## 1.3.0

### Minor Changes

- 5d131c6: mod が同梱 WASM とバイナリを扱える基盤を追加（`Ubi.asset`、`Ubi.fetch` の `responseType: 'arrayBuffer'`・`maxBytes`・`timeoutMs`・`signal`、`Ubi.runtime`、manifest の `assetIntegrity`）。Sandbox Worker の封鎖をプロトタイプチェーンの全段に広げ、Worker 専用の CSP（スクリプトの URL を許可しない）を配信するよう修正。`Ubi.fetch` はリダイレクトを追わず（`FETCH_REDIRECT_BLOCKED`）、取り消した依頼の承認画面は取り下げる（`self` の上書きだけでは `Object.getPrototypeOf(self).fetch` で本体 API に届いていた）。プロトコル v4。

### Patch Changes

- Updated dependencies [70ae199]
- Updated dependencies [5d131c6]
- Updated dependencies [1e313e9]
  - @ubichill/shared@1.7.0

## 1.2.2

### Patch Changes

- Updated dependencies [749cc83]
  - @ubichill/shared@1.6.0

## 1.2.1

### Patch Changes

- Updated dependencies [307340c]
  - @ubichill/shared@1.5.0

## 1.2.0

### Minor Changes

- 0d3bd18: ワールドの公開を 1 つの形・規則・方法にまとめる。本体の DB・リポジトリ（worlds/）・外部ホストのワールドを区別しない。

  - どのワールドも「定義・lock・署名」の組で、同じ規則で検証する。本体のワールドで署名が壊れていても、未署名に格下げせず拒否する
  - 本体は中身を書き換えない（metadata.name も）。同じワールドかは作者 + metadata.name で決まる。本体へ送る入口は `PUT /api/v1/worlds` だけ
  - `ubichill publish` は手元で署名した組をそのまま送る。prepare と `<world>.ubichill.json` は不要になった
  - 配り方も 1 つ: 本体のワールド（DB・リポジトリとも）は `/api/v1/worlds/<id>.yaml` と兄弟の `.lock.json` / `.sig.json` で、外部ホストと同じ形。以前の URL・共有 URL は `.yaml` に正規化し、保存済みのお気に入り・インスタンスの参照も書き換える
  - `worlds/trusted-authors.json` による特別な信用をやめた。公式アカウントの鍵もほかの作者と同じく WebFinger で確かめ、画面から取り消せる
  - lock に固定されていない mod は、配信場所に関係なく実行しない
  - リポジトリ（worlds/）のワールドは、作者がこのサーバーのアカウントのものだけ配る。ほかのサーバーの作者のワールドは写しを配らず、公式アカウントがプロフィールの「連合」でそのサーバーをフォローして一覧に出す（例: https://ubichill.com）
  - 使われていなかった `WORLDS_REGISTRY_URLS` とレジストリの列挙を削除
  - 共有 URL は `/@ID/名前`、配信は `/api/v1/authors/ID/worlds/名前.yaml`（作者と名前で決まり、ほかのサーバーも URL だけでたどれる）。保存には ID が要る
  - 名前（metadata.name）の変更は移動: 同じワールドのまま URL が変わり、以前の URL からもたどれる。エディタのワールド情報に名前の欄を追加
  - 公式ワールドの署名は、ほかの作者と同じく CI（公式アカウントの CI 用公開環境、Secret UBICHILL_CREDENTIALS）で main に入ったときに行う。署名ファイルはコミットしない（`pnpm sign:worlds` を廃止）
  - `ubichill publish` は複数のワールドをまとめて公開・書き出しでき、共有 URL を表示する

### Patch Changes

- Updated dependencies [0d3bd18]
  - @ubichill/shared@1.4.0

## 1.1.2

### Patch Changes

- Updated dependencies [25e2070]
- Updated dependencies [25e2070]
- Updated dependencies [25e2070]
- Updated dependencies [25e2070]
- Updated dependencies [25e2070]
  - @ubichill/shared@1.3.0

## 1.1.1

### Patch Changes

- c764ea4: スマホ/タブレットのタッチ操作に対応した。

  **入力**: 入力収集を PointerEvent 化し、各入力イベントに `pointerType`(mouse/pen/touch)を、
  mod へ `Ubi.hasCoarsePointer`(タッチ/ペンが使えるか。`any-pointer: coarse` も見るのでマウス併用の
  ハイブリッド端末でも true)を公開した。mod 開発者はこの 1 つの真偽値を見るだけで、見た目と
  ロジックの出し分けに集中できる。mod UI のポインタイベント detail には要素のローカル座標と
  要素サイズを渡す(`UiPointerActionDetail`)ので、要素の画面位置やビューポートサイズを知らなくても
  仮想スティックのようなドラッグ操作を実装できる。

  **画面固定オーバーレイ**: `ComponentConfig.overlay` / `EntityComponentSchema.overlay` を追加。
  画面の角(`top-left` 等)を指定すると transform.x/y を「その角からの距離」として解釈するので、
  画面サイズ(縦/横/タブレット)に依存せず HUD が画面内に収まる。`fill` は画面全体を覆うレイヤーで、
  1 Component で「左下にスティック・右下にボタン」のように複数箇所へ配置できる。
  manifest の値は Component 追加時の既定値で、以降は World Editor の Inspector で Entity ごとに
  上書きできる。

  **長押し対策**: タッチ/ペンの長押しで出るネイティブのコンテキストメニューを抑止し(テキスト入力欄は
  貼り付けのため除外)、mod 描画面ではテキスト選択も無効化した。選択ジェスチャがハプティクス(バイブ)の
  発生源なので、これを切らないと「どこを押しても振動する」状態が止まらない。

  **ドラッグの取り合い**: 何かを持っている間(`Ubi.grip`)はワールドのスクロールコンテナを
  `touch-action: none` にして、指のドラッグを mod の操作として扱う。既定ではブラウザがパン
  (スクロール)と解釈して `pointercancel` を発火させ、ペンで描く操作が最初の一筆で途切れていた。

  **掴む/離すの修正**: `Ubi.grip` が release の CMD を 2 回送っていた(holder 変化を検知する
  ゴースト防止経路と `release()` 自身)。先に届く座標なしの release で host 側の hold 状態が畳まれ、
  後から届く座標付き release が捨てられていたため、トレイへ戻したペンが指の最後の位置へ落ちていた。
  送信元を 1 か所に集約して戻り先を保持する。あわせて host 側は「今持っているもの」の release でだけ
  hold 状態を畳むようにした。持ち替え(A を持ったまま B を掴む)では B の hold の後に A の release が
  届くため、無条件に畳むと B の追従だけ止まり「ペンが追従しないのに描ける」状態になっていた。
  ストロークの座標はカーソルではなく「ペン先の実位置」から求めるようにした。ペンの形状・持ち方を
  知っているのはペン本体だけなので、ペン先の算出はペン側の責務にし、canvas は受け取った点を線に
  するだけにした(持ち方や見た目を変えても線はペン先から出る)。トレイへ戻すときはトレイ原点へ
  吸着させず、押した位置にペンを置く。

  **バグ修正**: `worldResolver` の正規化が Component のフィールドを列挙して組み直していたため、
  スキーマに追加した項目(overlay)を黙って落としていた。また入力座標をワールド座標へ直すための
  スクロール量供給元の登録がマウント時一度だけで、Worker 再生成(`myUserId` 確定・権限承認)で
  失われ、スクロール後に描いた線が指の位置からスクロール量だけずれていた。overlay Entity を
  掴んだときの座標系のずれも修正した。

- Updated dependencies [c764ea4]
  - @ubichill/shared@1.2.0

## 1.1.0

### Minor Changes

- 988f2c8: `ubichill install <world.yaml> --check` を追加した。`worlds/*.lock.json`（mod 完全性ロック）を
  書き換えず、現在の mod ビルドと一致しているかだけを検証し、不一致なら非ゼロ終了する。

  mod のソースを再ビルドしてハッシュが変わっても `worlds/*.lock.json` は自動更新されず、これまでは
  `ubichill install` の実行を忘れると気づけないまま陳腐化していた（ローカル開発では console.warn の
  み・ビルド後に古いハッシュのファイルが消えると SPA fallback の HTML を worker として読み込もうと
  して失敗する、という分かりにくい壊れ方をする）。

  `worlds/*.lock.json` は `pnpm-lock.yaml` と同じ「コミットされる、レビュー可能な固定ピン」という
  位置づけ（外部/URL 由来のワールドを読み込む側は今も不一致を fail-closed 拒否する。参照:
  `packages/loader/src/acquireMod.ts` の `requiresLock`）。そこで `pnpm build:workers` の最終
  ステップとして `worlds/*.yaml` 全件の lock を自動再生成するようにし（`pnpm gen:world-locks` /
  `scripts/world-locks.mjs`）、「mod を直したのに手動コマンドを忘れて陳腐化する」というミスの
  クラスを無くした。CI では `pnpm build:workers`（regen 込み）の直後に `git diff --exit-code --
worlds/` を実行し、再生成後の内容とコミット済みの内容がズレていれば（＝再生成した lock を
  コミットし忘れていれば）落とす（frozen-lockfile チェックと同じパターン）。
  `pnpm verify:world-locks`（`scripts/world-locks.mjs --check`）はローカルで手早く陳腐化だけ
  確認したいときのユーティリティとして残す。あわせて、開発時の console.warn 2 箇所に
  `ubichill install <world.yaml>` を促す具体的なヒントを追加した。

### Patch Changes

- 7c89fcb: 1 Entity に複数 Component を配置できるようにし、Component 単位で `transform` を上書き可能にした。`dataFields` に `entityRef`/`entityRefArray` 型を追加し、mod が Editor 上で他 Entity を明示的にターゲティングできるようにした。

  - `entityRef`/`entityRefArray` で明示配線した Entity は `watchScope` 外でも読み書きを許可する(`declaredTargets`)。
  - Component の見た目（jsx/canvas/ロジック）は manifest 宣言ではなく `canvasTargets` / `ui:render` capability から自動判定するようにした（`renderKind` 宣言は不要）。
  - ワールドの `dependencies[].source` から `type` ディスクリミネータを廃止し、`url` の有無で「外部 URL / ローカル（public mods）」を判定するようにした（旧 `type` は無視され後方互換）。
  - `ubichill build` が出力する `index.json` に外部レジストリの既存バージョン履歴をマージするようにし、mod 開発者がバージョン管理を意識しなくても複数バージョン公開が維持されるようにした。

  あわせて、`Ubi.entity().update()` の自己更新が `watchScope` チェックで誤って拒否される重大なリグレッションを修正した。`onUpdateEntity`/`onDestroyEntity` が受け取る id は componentInstanceId であり GameObject id とは別の識別子空間だったが、旧実装はこれを混同しており全 mod の自己更新が壊れていた。

- Updated dependencies [988f2c8]
- Updated dependencies [7c89fcb]
- Updated dependencies [7c89fcb]
- Updated dependencies [7c89fcb]
- Updated dependencies [7c89fcb]
  - @ubichill/shared@1.1.0

## 1.0.1

### Patch Changes

- Updated dependencies [13aee7d]
- Updated dependencies [13aee7d]
  - @ubichill/shared@1.0.1
