# @ubichill/ui-renderer

## 3.0.19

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

## 3.0.18

### Patch Changes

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

## 3.0.17

### Patch Changes

- Updated dependencies [6b7e38d]
  - @ubichill/shared@1.17.1

## 3.0.16

### Patch Changes

- Updated dependencies [84e07a3]
- Updated dependencies [0d05e59]
  - @ubichill/shared@1.17.0

## 3.0.15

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

## 3.0.14

### Patch Changes

- Updated dependencies [be9da67]
- Updated dependencies [86a3e4f]
- Updated dependencies [f8c52bb]
- Updated dependencies [2a500f2]
- Updated dependencies [833415f]
  - @ubichill/shared@1.15.0

## 3.0.13

### Patch Changes

- Updated dependencies [6ba0785]
- Updated dependencies [787dfc4]
- Updated dependencies [4424709]
  - @ubichill/shared@1.14.0

## 3.0.12

### Patch Changes

- Updated dependencies [d6764be]
- Updated dependencies [890dd1d]
  - @ubichill/shared@1.13.0

## 3.0.11

### Patch Changes

- Updated dependencies [abbb4db]
- Updated dependencies [abbb4db]
- Updated dependencies [abbb4db]
- Updated dependencies [04d9050]
- Updated dependencies [04d9050]
  - @ubichill/shared@1.12.0

## 3.0.10

### Patch Changes

- Updated dependencies [24578ca]
- Updated dependencies [b4c63fa]
- Updated dependencies [24578ca]
  - @ubichill/shared@1.11.0

## 3.0.9

### Patch Changes

- Updated dependencies [d7850d7]
  - @ubichill/shared@1.10.0

## 3.0.8

### Patch Changes

- 4afeacc: mod の UI の入力欄に打った文字が、ワールドのキー入力としてすべての mod に配られていたのを直した。Shadow DOM の外で受けたキーの打ち先を、付け替え前の要素（`composedPath()` の先頭）で判定する。contenteditable への入力も配らない。
- 4afeacc: mod の UI を描くときの許可判定を HTML と SVG で揃えた。SVG に付けた `onclick` などのイベント属性が Host のページで実行される穴を塞ぐ。SVG の参照（`<use href>`・`url()`）は同じ文書内だけにし、インラインスタイルの `url()`・`image-set()` などは捨てる（ドメイン承認を通らない送信経路になるため）。リンクは別タブ・opener なしで開き、フォームは送信させず、パスワード欄は描かない。
- Updated dependencies [70b6047]
- Updated dependencies [c0164c3]
- Updated dependencies [db4057f]
- Updated dependencies [319eb74]
- Updated dependencies [f942349]
- Updated dependencies [4afeacc]
- Updated dependencies [0030710]
- Updated dependencies [ac490dd]
  - @ubichill/shared@1.9.1

## 3.0.7

### Patch Changes

- Updated dependencies [902a24c]
- Updated dependencies [a5d6f3a]
- Updated dependencies [9d7c2d9]
- Updated dependencies [18142c5]
- Updated dependencies [b802a3c]
  - @ubichill/shared@1.9.0

## 3.0.6

### Patch Changes

- Updated dependencies [c6cba3a]
  - @ubichill/shared@1.8.0

## 3.0.5

### Patch Changes

- Updated dependencies [70ae199]
- Updated dependencies [5d131c6]
- Updated dependencies [1e313e9]
  - @ubichill/shared@1.7.0

## 3.0.4

### Patch Changes

- Updated dependencies [749cc83]
  - @ubichill/shared@1.6.0

## 3.0.3

### Patch Changes

- Updated dependencies [307340c]
  - @ubichill/shared@1.5.0

## 3.0.2

### Patch Changes

- Updated dependencies [0d3bd18]
  - @ubichill/shared@1.4.0

## 3.0.1

### Patch Changes

- Updated dependencies [25e2070]
- Updated dependencies [25e2070]
- Updated dependencies [25e2070]
- Updated dependencies [25e2070]
- Updated dependencies [25e2070]
  - @ubichill/shared@1.3.0

## 3.0.0

### Minor Changes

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

### Patch Changes

- Updated dependencies [c764ea4]
  - @ubichill/shared@1.2.0

## 2.0.0

### Patch Changes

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
