# @ubichill/core-components

## 1.2.0

### Minor Changes

- c5b4a31: 動画のファイルを流す本体の部品 `core:video` を足し、`core:media`（mod が参照で指して動画を描く場所）を無くした。

  - `core:video`: `src`（上げた動画・外のサイトの動画のファイル・`asset:<パス>`）・`fit`・`loop`・`sound`。見る人ごとに流れる。音は、見る人がページを操作したとブラウザが数えてから出す。YouTube などのページの URL は、エディタと公開で動画プレイヤー（mod）へ案内する（ワールドを読むときは断らない）。
  - `core:media` を無くした。前の版のワールドの `core:media` は知らない本体の部品として残し、何も描かない（エディタは「無くなった部品」と代わりを知らせる）。mod の動画は `mediaTargets` で自分の枠に描く。`core:media` を指す前の版の mod（動画プレイヤー 4.x）は動画が映らず、Host が mod の更新を促す。
  - 公開済みの manifest のプレハブにある知らない `core:*`（`core:media` など）は、読む側では断らない（動画プレイヤー 4.1.0 を読み続けられる）。作る側（`ubichill build`）だけが断る。
  - SDK: `CORE_COMPONENT_TYPES` に `video` を足した。`media` は名前だけ残し（Host は描かない）、`Ubi.runtime.supports('media:surface')` は常に false。
  - CLI: `component: 'core:media'` を指す参照フィールドがあればビルドを止める（データだけの型も）。
  - mod の動画（`Ubi.media`）: 読み込みの許可を待つ間も、見せる・隠すをすぐ効かせる（続けて destroy すると、空の黒い面が見せたまま残っていた）。destroy した面は隠し、同じ面にもう一度読み込めるようにした（destroy の後の load が待ったままになっていた）。

- d9c698f: フィード（本体が配る、ワールドから読める情報）を足す。最初のフィードは「にぎわっているインスタンス」（`instances.lively`: このサーバーの、だれでもそのまま入れるインスタンスのうち 2 人以上いるものを人数の多い順に）で、`GET /api/v1/feeds/instances.lively` でログインせずに読める。データの部品 `core:feed` を足し、UI・テキスト・イメージ・ポータルが `source`・`item` で指して、その何件目かを見せる・行き先にする（テキストは `{worldName}` などを差し込む。指した件が無ければ描かない。ポータルは `world` へ）。フィードは公開と個人に分け、mod が読めるのは公開のものだけ（docs/design/feeds.md）。preview のスモークでフィードの API を確かめる。
- cfbb0cd: ワールドに奥行きと動きを足す。奥の層（`overlay: 'backdrop'`。ワールドの後ろの画面全体、背景を描く mod に使う）、Entity の視差（`parallax`。見た目だけで当たり判定は transform のまま）、背景の動画（`environment.backgroundVideo`。最後から最初に戻るつなぎ目を `backgroundVideoFade` 秒でなめらかにできる）と背景の動く速さ（`environment.backgroundParallax`）、`core:image` の動き（`motion`: ゆれる・ふわふわ・呼吸・ゆらめき）。設定の「表示」に「ワールドの動き」（動きを減らす。既定は OS の設定に従う）を足し、止めると絵の動き・動画・視差が止まる。
- 8e08e91: ワールドに素材（画像・動画）を含められるようにする。参照は `asset:<パス>`、中身は YAML の隣の `<名前>.assets/<パス>`、ハッシュは定義の `spec.assets`（作者の署名が素材の中身まで守る）。読む側は、読んだワールドの URL から素材の URL を決める（`resolveAssetRefs`・`assetUrlOf`。GitHub の blob の URL は YAML と同じく raw の URL の隣。`toRawGitHubUrl` を backend から shared に移す）。URL には中身から作った `?v=`（`assetVersionOf`）を付ける。参照は前後の空白を除いて読む（core:image の src と同じ）。形式の版 `ubichill.com/v1alpha2` を足し、素材・奥の層（`overlay: backdrop`）を使うワールドだけこの版で書く（`worldApiVersionFor`・Entity を置き換えて版を付け直す `withInitialEntities`）。エディタの `withDriveAssets` は変えるものが無ければ同じ値を返し、`assets` の位置と並びを保つ。知らない版は、新しい ubichill のワールドかもしれないと知らせて断る。
- cc5506c: 本体の部品 `core:remix`（リミックス）を足す。押すと、このワールドのコピーを押した人の新しいワールドとして編集画面で開く。行き先は書けず、作者が置くことがコピーを勧める印になる（`label` は読み上げの名前だけ）。ワープ・スイッチと同じく自分ではボタンを描かず、同じ Entity のボタンにした UI で押す。エディタは足すときに「コピーして編集」のボタンも用意する。ポータルと同じく部屋を出るスクリプトなので、1 つのボタンで動くのは並びの最初の 1 つだけ。SDK の `CORE_COMPONENT_TYPES` に `remix` を足した。preview のスモークで、Home の看板のボタンから Home のコピーがエディタで開くことを確かめる。

### Patch Changes

- dec83b2: ワープ（`core:warp`）・スイッチ（`core:switch`）は自分のボタンを描かなくなった。同じ Entity の「ボタンにする」をオンにした UI（`core:ui` の `button: true`）を押したときだけ動く。ポータル（`core:portal`）は今まで通り、UI のボタンが無ければ自分の丸い窓を出す。

  - 前の版で作った、UI の無いワープ・スイッチは部屋でボタンが出なくなる。エディタで開くと「押すボタンがありません」と知らせ、「ボタンを足す」で前の版と同じ文字（`label`、無ければ部品の名前）のボタンを足せる。
  - エディタでワープ・スイッチを足すと、押すボタンも用意する。UI があればそれをボタンにし、イメージ・テキストだけの Entity には塗りなしのボタンを重ね、何も描かない Entity には名前の入ったボタンを足す。ポータル・動画・mod の見た目がある Entity には足さない（重ねると丸い窓や操作を奪う）。
  - 塗りなしのボタンの読み上げの名前は、スクリプトの `label`、無ければ部品の名前（ワープ・スイッチ・ポータル）にする。
  - ヒエラルキーの目は Entity の `visible` を書き換える（ワールドの定義に残り、部屋でも最初から隠れる）。エディタだけの「隠す」と、インスペクターの「最初から見せる」は無くした。
  - `core:warp`・`core:switch` の `label` の説明を、読み上げの名前と、ボタンを足すときの文字に直した。

## 1.1.0

### Minor Changes

- 8806acb: UI（`core:ui`）を、Entity の大きさの四角にする（FigJam の図形と同じ考え方）。塗り（`fill`）・枠線（`border`・`borderWidth`）・角丸（`radius`）・テキスト（`text`・`size`・`color`・`align`・`bold`）を持ち、`button: true` で押せるようになる。押すと、同じ Entity のスクリプト（ワープ `core:warp`・スイッチ `core:switch`・ポータル `core:portal`）を動かす。ワープ・スイッチは並び順に動かし、部屋を出るポータルは並びの最初の 1 つだけを最後に動かす（2 つ目からのポータルは動かず、エディタで知らせる）。押した動きが終わるまで同じボタンは押し直しても動かず、ボタンにした UI の `markup` は見た目だけ（中のリンクは押せない）。エディタの UI・テキストの欄は、data に無い項目に部屋で描く値を出す（置いたときの白い角丸の四角と「ようこそ」は、足したときの data として書く）。スクリプトは、ボタンにした UI があると自分では描かず、無ければ今まで通りの標準のボタンを出す。HTML 風の UI データ（`markup`）は上級者向けとして残す（書くとテキストの代わりに描く）。書いていない項目は描かないので、前の版の `core:ui` の見た目は変わらない。

  本体の部品の表示名を、型の名前の読みにそろえる（コライダー・メディア・UI・イメージ・テキスト・ポータル・ワープ・スイッチ・スポーン）。「入口」「最初の場所」「画像」「文字」と呼んでいたものは、YAML の `core:portal` などと対応が分からなかった。ポータルの既定の名前と、公開に要るサムネイルの説明も「ポータル」にする。

- 26c5bbc: mod を書かなくてもワールドに置ける本体の部品を足す: 画像（`core:image`）・文字（`core:text`）・ほかのワールドへの入口（`core:portal`）。ワールドの背景に画像を敷けるようにする（`environment.backgroundImage`・`backgroundImageFit`）。ワールドの作者は画像をこのサーバーに上げられる（`POST /api/v1/assets`。作り直した WebP を中身のハッシュの URL で配る。1 人 200 枚・200 MB まで。マイグレーション 0045）。

  mod に埋め込まれる本体の部品の一覧が増えたので、公式ワールド（弾幕）の mod danmaku を 1.0.5 に上げる。

- 396d07d: ワールドを読む側（部屋・サーバー・ほかのサーバーのワールドを読むとき）は、この版が知らない本体の部品（`core:*`）と、本体の部品の知らない項目を断らずに残し、使わないようにする。新しい ubichill で部品を足しても、ワールドがこの版以降のサーバーで開けなくなることはない。書く側は今まで通り確かめる。エディタは確認の一覧に出し、`ubichill publish` は公開を止め、`ubichill dev` は警告を出す。部屋では、表示されない部品があることをコンソールに出す。core-components に、知らない項目を捨てて読む `readCoreData`・`readCoreComponentData` と、書く側で使う `unknownCoreComponentKeys` を足す。
- 1b1d1d1: mod を書かずに置ける動きの部品を足す: 最初の場所（`core:spawn`。部屋に入ったとき画面の中心に来る）、ワープ（`core:warp`。押すとワールドの中の別の Entity へスクロールする）、スイッチ（`core:switch`。押すと対象の Entity の見える・見えないを部屋の全員の画面で切り替える）。Entity に `visible`（`false` なら最初は見えない。子も）を足す。インスタンスは見えない Entity の一覧をスナップショットの `hiddenEntities` に持ち、`switch:press` を確かめてから切り替えて `entity:visibility` で配る。公式ワールド（弾幕）の mod danmaku を 1.0.6 に上げる（mod に埋め込まれる部品の一覧が増えたため）。
