# ubichill ワールド定義フォーマット (`ubichill.com/v1alpha1`・`v1alpha2`)

これは**正確なフィールド定義（正準リファレンス）**。思想・全体像は [WORLD_AS_CODE.md](./WORLD_AS_CODE.md)。

ワールドは 1 つの YAML（または JSON）ドキュメントで自己記述する。**この仕様に従っていれば、誰がどこにホストしても、任意の ubichill インスタンスが URL からそのワールドを解決してインスタンスを立てられる**（連合）。

- **ワールド＝URL**：ワールドの一意キーは、その定義を返す URL。
- 取得は素の `GET <url>`（`Accept: application/yaml` で YAML、既定 JSON のホストもある）。
- インスタンス側は取得した定義を検証し、`initialEntities` を配置してインスタンスを生成する。

## 最小例

```yaml
apiVersion: ubichill.com/v1alpha1
kind: World
metadata:
  name: my-world            # kebab-case（[a-z0-9-]、1–50 文字）。ワールドの名前で、本体での URL は /@<ID>/my-world
  version: 1.0.0            # SemVer
  author:                   # 任意
    name: Alice
    url: https://example.com   # 任意
  remixOf:                  # 任意。直前のリミックス元。編集画面でリミックスすると書かれる（自己申告で、権限の判定には使わない）
    url: https://example.com/worlds/home.yaml   # 認証情報・クエリ・フラグメントは書けない
    displayName: ホーム
spec:
  displayName: マイワールド    # 表示名（必須）
  description: 説明            # 任意
  thumbnail: https://.../thumb.png  # 公開に必要（URL か asset:<パス>）。ワールドの一覧と、ほかのワールドのポータルに出る
  capacity:
    default: 10             # 既定人数
    max: 20                 # 上限人数
  environment:              # 任意
    backgroundColor: "#F0F8FF"   # HEX
    backgroundImage: https://.../bg.webp  # 任意（http(s) の URL か asset:<パス>）
    backgroundImageFit: cover # 任意。cover（既定・広さいっぱいに広げる）か tile（元の大きさで並べる）
    backgroundVideo: https://.../bg.mp4   # 任意（http(s) の URL か asset:<パス>）。音なしでくり返す。画像より手前
    backgroundVideoFade: 1    # 任意（0〜3 秒）。最後から最初に戻るとき、最後のコマをこの秒数で消す（つなぎ目の飛びを隠す）。0（既定）はそのまま戻る
    backgroundParallax: 1     # 任意（0〜1）。背景がスクロールで動く速さ。1（既定）はワールドといっしょ、0 は画面に固定
    worldSize: { width: 2000, height: 1500 }
  initialEntities: []       # 後述（既定 []）
```

### `environment.worldSize` と `Ubi.ride`

既定では自分の位置はマウス追従（`pointermove` + ネイティブスクロール）で、`worldSize` はスクロールコンテナの初期サイズのヒントに過ぎず強制力は無い。

乗り物 Entity を持つ mod が `Ubi.ride.exclusive()` を宣言すると、ユーザーがそれに乗っている間だけアバターが OS カーソルから切り離され、矢印キーでの移動＋カメラ追従（このときだけ `worldSize` がパン可能範囲としてクランプされる）に切り替わる。降りると通常のマウス追従に戻る。マウス操作とキーボード操作はワールド単位の排他設定ではなく、乗車状態によって動的に切り替わる。

## `spec.initialEntities`（ECS 配置）

ワールドの中身は Entity（＝GameObject）の木で表す。

- **Entity**：`id`＋`transform`＋`components[]` を持つ「箱」。`children[]` で入れ子。id はツリー全体で一意。
- **`name`**（任意）：表示名（50 文字まで、日本語も可）。エディタのヒエラルキーや枠に出すだけで、参照（`entityRef`・`core:warp` の行き先など）は `id` で行う。省略は `id` を出す。
- **Component**：`type: "<modId>:<componentName>"`（例 `pen:tray`）で振る舞いを配布。1 Entity に複数可。`data` は Component ごとの初期値。
- **`overlay`**（Component ごと・任意）：画面に固定して描く。角（`top-left` など）はその角からの距離、`fill` は画面全体の HUD、`backdrop` はワールドの後ろの画面全体（奥の層。背景を描く mod に使う。ポインタは受けない）。
- **`parallax`**（Component ごと・任意、0〜3）：スクロールで動く速さ。1（既定）はワールドと同じ、1 より小さいと奥（遠い山など）、大きいと手前。見た目だけで、当たり判定（collider・spawn・warp の場所）は `transform` のまま。設定の「ワールドの動き」で動きを減らした人には 1 として描く。
- **`visible`**（任意）：`false` なら部屋に入った時点で見えない（子も）。描かず、押せず、当たり判定もしない（mod の Worker は動き続ける）。`core:switch` で部屋の全員の画面で切り替わる。省略は見える。
- **`prefab`**（任意）：package のプレハブを配置したときに作る親 Entity（子にプレハブの Entity 一式を持つ）の出典（`PrefabLink`）。
  `{ modId, name, version, manifestIntegrity, baseUrl?, author?, entityIds }`。`entityIds` はプレハブ内の Entity id → 配置した id の対応。
  差分更新は `manifestIntegrity` で元の版の manifest を配布先から取り直して比べる。Unpack すると外れる（[MOD.md のプレハブ](../MOD.md#プレハブ)）。

```yaml
initialEntities:
  - id: tv
    transform: { x: 0, y: 0, z: 0, scale: 1, rotation: 0 }   # w/h は任意
    tags: [surface]                                          # 任意（kebab 系）
    components:
      - type: example:screen
    children:
      - id: remote
        transform: { x: 0, y: 320 }
        components:
          - type: example:remote
            data:
              screen: tv          # 参照フィールド: example:screen を持つ Entity の id
```

### 参照フィールド（Component 同士の配線）

Component が別の Component と連携するときは、mod が `dataFields` に参照フィールド（`entityRef` / `entityRefArray`）を
宣言し、作者が値に **Entity の id** を書く（World Editor では Hierarchy からドロップする）。

- 参照が `component: <型>` を宣言していれば、指す Entity はその型の Component を持っていなければならない。
- `required` の参照が未設定・指す Entity が無い・型が合わないときは、World Editor（Hierarchy の印と Inspector）と
  `ubichill dev`（ターミナル）が知らせる。ワールドは作れるが、その参照に送るイベントは届かない。
- 相手を置く場所は自由（同じ Entity・子・別の木のどこでもよい）。親子や兄弟の形で連携を決める mod では、
  その mod の説明に書かれた形に従う。

上限（`LIMITS`）: initialEntities 最大 500、Component/Entity 最大 32、tags 最大 10、YAML 100KB。

### 組み込み Component（`core:*`）

Host が持つ Component。mod を読み込まずに使え、`dependencies` にも書かない。`core:` は予約名で、mod には使えない。
クライアントからは作成・変更できない（ワールド定義でだけ置ける）。

読む側（部屋・サーバー）は、その版が知らない `core:*` と、知っている部品の知らない項目を断らずに残し、使わない（新しい Ubichill で足した部品のワールドも、一部を除いて開ける）。部屋ではコンソールに知らせる。書く側では、World Editor が確認の一覧に出し（保存は止めない）、`ubichill dev` は警告、`ubichill publish` は公開を止める。値の誤り（範囲・形）は読む側でも断る。

| 型 | 役割 | `data` |
|---|---|---|
| `core:collider` | 当たり判定の形 | `shape: rect`（`size: { w, h }` か `entity`）または `shape: circle`（`radius`）。`offset`・`isTrigger`・`layer`・`mask` |
| `core:video` | 動画のファイル（MP4・WebM）を Entity の矩形に流す。見る人ごとに流れ、部屋の全員で位置はそろえない。押せない（下のものの操作を邪魔しない）。動きを減らす設定の人・裏のタブ・エディタでは止まる | `src`: http(s) の URL（このサーバーに上げた動画・外のサイトの動画のファイル）か `asset:<パス>`（空なら枠だけ描く。YouTube などのページの URL は断る）。`fit`: `contain`（既定）か `cover`。`loop`: くり返す（既定 true）。`sound`: 音を出す（既定 false。見る人がページを操作するまでは音なし。HUD の「音声」に従う） |
| `core:ui` | Entity の大きさの四角（FigJam の図形と同じ考え方）。テキストを入れられ、ボタンにすると押したときに同じ Entity のスクリプト（`core:warp`・`core:switch`・`core:portal`）を動かす | `text`（2,000 文字まで）・`size`・`color`・`align`（既定 `center`）・`bold`。`fill`・`border`: `#RRGGBB` か `transparent`（既定）。`borderWidth`: px（0〜20、既定 2）。`radius`: 角丸の px（0〜1000、既定 0）。`button`: 押せるようにする（既定 false）。`markup`: HTML 風の文字列（2 万文字まで。書くとテキストの代わりに描く。上級者向け）。書いていない項目は描かない（塗りなし・枠なし） |
| `core:image` | 画像（絵・写真・看板の絵）。大きさは `transform` の `w`・`h` | `src`: http(s) の URL（エディタの「アップロード」でこのサーバーに置ける）。`fit`: `contain`（既定）・`cover`・`fill`。`alt`: 説明（200 文字まで）。`motion`: `none`（既定）・`sway`（ゆれる）・`float`（ふわふわ）・`breathe`（呼吸）・`flicker`（ゆらめき）。動きを減らした人には止まって見える |
| `core:text` | 文字（看板・案内）。改行はそのまま出す | `text`（2,000 文字まで）。`size`: px（8〜200、既定 24）。`color`: `#RRGGBB`。`background`: `#RRGGBB` か `transparent`（既定）。`align`: `left`・`center`・`right`。`bold` |
| `core:portal` | 押すと、ほかのワールドのパブリックの部屋へ移るポータル（確かめてから今の部屋を出る。人のいちばん多い部屋に入り、無ければ作る。行き先がプライベートのワールドなら鍵を出して押せない）。行き先のワールドのサムネイルを丸い窓に出し、上に名前を出す（Ubichill の画面とエディタだけ。world.html では印だけ） | `world`: 行き先（`@ID/名前`・このサーバーのワールドの ID・ワールドの http(s) URL）。`source`・`item`: 行き先を、指したフィードの部品の何件目かのインスタンスにする（下の `core:feed`。行き先のワールドと人数を出す。その件が無いときは `world` へ、それも空なら押せない）。`label`: ポータルの名前（60 文字まで。空なら行き先のワールドの名前、引けなければ「ポータル」） |
| `core:feed` | データの部品: フィード（本体が配る、ワールドから読める情報）を見る人ごとに読む。描かない（エディタでだけ名札を出す）。UI・テキスト・イメージ・ポータルが `source`（この Entity の ID）と `item`（何件目か、1 から）で指す。指した件が無い・まだ読めていない UI・テキスト・イメージは描かない。UI のボタンで動かすポータルは、その UI が見せている件へ移る（カードのポータルには `source` を書かなくてよい。押したときに一覧からその件が消えていれば、読み直した一覧の同じ番目へ）。エディタの「画面から撮る」では、フィードを指した部品に今の値を描かない（ほかのワールドのその時の名前をサムネイルに残さない）。読む側は知らないフィード名・上限（20）を超える件数を断らず、件が無いもの・上限に丸めたものとして読む。テキスト・UI の `text` の `{worldName}`・`{people}`・`{capacity}` はその件の値に置き換える（`markup` には差し込まない）。イメージはその件の画像（ワールドのサムネイル）を描く | `feed`: `instances.lively`（このサーバーの、だれでもそのまま入れるインスタンスのうち 2 人以上いるものを人数の多い順に）。`limit`: 読む件数（1 以上、既定 5。20 を超える値は 20 として読む）。`excludeHere`: 今いるインスタンスを除く（既定 true） |
| `core:warp` | 押すと、行き先の Entity が画面の中心に来るようにスクロールする（ワールドの中で見る場所を変えるだけ。本人の画面だけ）。自分では描かない | `target`: 行き先の Entity の id（空なら押せない）。`label`: 読み上げの名前（60 文字まで） |
| `core:switch` | 押すと、対象の Entity（と子）の見える・見えないを部屋の全員の画面で切り替える。切り替えはインスタンスが行い、部屋ごとの状態（部屋が無くなると最初に戻る）。自分では描かない | `targets`: Entity の id の列（32 個まで）。`label`: 読み上げの名前（60 文字まで） |
| `core:remix` | このワールドから新しいリミックスを作るか、自分のワールドの続きを編集するかを選ぶ。選ぶと今のインスタンスを出て編集画面を開く。行き先は書けず、いつも置いたワールド（作者がこの部品を置くことが、コピーを勧める印。[設計](../design/world-remix.md)）。Ubichill の画面でだけ押せる（world.html・エディタのプレビューでは押せない）。自分では描かない | `label`: 読み上げの名前（60 文字まで） |
| `core:spawn` | スポーン。部屋に入ったとき、この Entity が画面の中心に来るようにスクロールする（複数あればどれか 1 つ。見えない印は使わない）。部屋では描かない | なし |

`core:warp`・`core:switch`・`core:portal`・`core:remix` はスクリプト（押したときの動き）。同じ Entity に `button: true` の `core:ui` があれば、自分では何も描かず、その UI を押したときに動く。1 つのボタンで複数のスクリプトを動かせる。部屋の中で済むもの（`core:warp`・`core:switch`）を並び順に動かし、部屋を出るもの（`core:portal`・`core:remix`）は並びの最初の 1 つだけを最後に動かす（ポータルがワープより前に並んでいても最後。2 つ目からの部屋を出るものは動かず、最初のポータルの行き先が空・読めなくても 2 つ目へは移らない。エディタは動かないものに知らせを出す）。押した動きが終わるまで（ポータルなら移るのを確かめる画面に答えるまで）、同じボタンを押し直しても動かない。移る前に確かめる画面には、ポータルの `label`、無ければ行き先のワールドの名前、それも引けなければ UI のテキストか「ポータル」を出す。ボタンにした UI の `markup` は見た目だけで、中のリンクは押せない（押すとボタンとして動く）。`core:warp`・`core:switch`・`core:remix` は自分では何も描かないので、ボタンにした `core:ui` が無いと押せない（前の版の Ubichill は、ワープ・スイッチに標準のボタンを出していた。エディタは足すときにボタンも足し、無いままなら知らせる）。`core:portal` はボタンにした UI が無ければ行き先のサムネイルの丸い窓を出す。`label` は、ポータルでは丸い窓に出す名前、どれも UI のボタンのテキストが空のときの読み上げの名前。

部屋にいる人がランチパッドから開くポータル（行き先が部屋。data は `room`・`expiresAt`・`ownerName`）も `core:portal` だが、インスタンスが作るもので、ワールドには書かない（[設計](../design/world-building.md#部屋で置くポータル)）。

`core:image`・`core:text`・`core:portal`・`core:feed`・`core:video`・`core:remix` と、部品の `source`・`item`・`core:warp`・`core:switch`・`core:spawn`、`core:ui` のテキスト・四角・ボタン、Entity の `visible`・`name`、背景の画像、`overlay: backdrop`・`parallax`・背景の動画・`core:image` の `motion` は、足した後の版の Ubichill でしか使えない（`visible` を知らない版は、見える Entity として描く）。読む側が知らない部品を残すようになる前の版のサーバーは、定義の検査で断る。

```yaml
- id: rain
  transform: { x: 100, y: 100, w: 640, h: 360 }
  components:
    - type: core:video
      data: { src: asset:rain.mp4, fit: cover }
```

`core:media`（mod が参照で指して動画を描く場所）は無くなった。前の版のワールドに置いた `core:media` は、知らない本体の部品として残すだけで何も描かない（エディタが知らせる）。YouTube などを流すのは mod の動画プレイヤーで、動画は mod 自身の枠に描く。

`core:ui` の `markup` は、mod の UI と同じ描画（Shadow DOM・許可リスト）で描く。

- 使えるタグ・属性は mod の UI と同じ（`div`・`p`・`h1`〜`h6`・`a`・`img`・`ul`・`table`・`svg` など）。SVG の `viewBox`・`linearGradient` など大文字を含む名前もそのまま書ける。
- 使えないタグ（`b`・`i`・`center`・`font` など）は、タグを外して中身の文字だけを描く（太字にしたいときは `strong`）。
- `script`・`style`・`template`・`iframe` などは中身ごと捨てる。`on*` 属性も捨てる（押しても何も動かない）。
- 要素名でない `<`（`x<y` など）は文字として描く。
- `style` 属性は使える。ただし外部の取得を起こす値（`url(...)` など）は描かない。
- リンク（`a href`）と画像（`img src`）は **https だけ**（画像は `data:image/` も可）。http・相対パス・`javascript:` などは描かない（mod の UI より狭い）。
  リンクは新しいタブで開き、参照元を送らない。
- 画像は利用者のブラウザが置き場所に直接取りに行く。参照元（部屋の URL・名前）は送らない（`referrerpolicy` は `no-referrer` に固定し、作者の指定は使わない）が、
  置き場所のサーバーには利用者の IP アドレスと読み込んだ時刻が見える。
- 入れ子は 32 段・要素は 2000 個まで。深すぎる部分は中身ごと描かない（浅い部分は描く）。
- 閉じ忘れなどの壊れた書き方でも、読める範囲で描く。World Editor の Inspector が、描かれないものを知らせる。

```yaml
- id: sign
  transform: { x: 100, y: 100, w: 360, h: 140 }
  components:
    - type: core:ui
      data:
        markup: |
          <div style="padding: 12px; background: #fff7e6; border-radius: 8px">
            <h2>ようこそ</h2>
            <p>ルールは<a href="https://example.com/rules">こちら</a></p>
          </div>
```

```yaml
- id: welcome
  transform: { x: 120, y: 80, w: 480, h: 64 }
  components:
    - type: core:text
      data: { text: "ようこそ", size: 40, bold: true, align: center }
- id: photo
  transform: { x: 120, y: 160, w: 480, h: 320 }
  components:
    - type: core:image
      data: { src: "https://ubichill.example/api/v1/assets/<hash>.webp", fit: cover, alt: "海の写真" }
- id: to-cafe
  transform: { x: 640, y: 160, w: 200, h: 56 }
  components:
    - type: core:portal
      data: { world: "@alice/cafe", label: "カフェへ" }
- id: back-button
  transform: { x: 880, y: 160, w: 200, h: 64 }
  components:
    - type: core:ui
      data: { text: "最初に戻る", fill: "#ffffff", border: "#1b2a44", radius: 32, button: true }
    - type: core:warp
      data: { target: welcome }
- id: door
  transform: { x: 1120, y: 160, w: 160, h: 240 }
  components:
    - type: core:image
      data: { src: "https://ubichill.example/api/v1/assets/<hash>.webp", alt: "扉" }
    - type: core:ui
      data: { button: true }   # 塗りも枠も無い、押せるだけの四角（扉の絵を押すとワープ）
    - type: core:warp
      data: { target: welcome, label: "最初に戻る" }
```

### ワールドに含める素材（`spec.assets`・`v1alpha2`）

画像・動画は、外の URL を指す代わりにワールドに含められる。中身は YAML の隣の `<名前>.assets/` に置き（`.lock.json`・`.sig.json` と同じ並び）、定義はパスとハッシュを持つ。

```
worlds/
  default.yaml
  default.lock.json
  default.assets/
    hill.svg
    thumbnail.png
```

```yaml
apiVersion: ubichill.com/v1alpha2
spec:
  thumbnail: asset:thumbnail.png
  assets:                                   # パス → ハッシュ（SRI。ubichill install が書く）
    hill.svg: sha256-ew26f74S/CLEsP1/vZm56Jp/ILxzzdaKsQ8tC7L8YFM=
    thumbnail.png: sha256-hjn542FtmqjccotltwokQhXMWxGabXvToTuYJnQFpBg=
  initialEntities:
    - id: hill
      transform: { x: 0, y: 1080, w: 2000, h: 520 }
      components:
        - type: core:image
          data: { src: asset:hill.svg }
```

- 参照（`asset:<パス>`）を書ける場所: `thumbnail`・`environment.backgroundImage`・`environment.backgroundVideo`・`core:image` の `src`。mod の data には書けない（mod の約束は mod が決める）。
- 読む側は、読んだワールドの URL から素材の URL を決める: `https://a.example/worlds/default.yaml` なら `https://a.example/worlds/default.assets/hill.svg`。作者は別の場所を指せない。同じ定義でも、配るサーバーごとに自分の素材を使う（本体の Home はどのサーバーでも自分の `default.assets/` を使う）。GitHub の blob の URL は、YAML を読む raw の URL（`raw.githubusercontent.com`）の隣にする。読む側は中身のハッシュから作った `?v=<16 文字>`（SHA-256 の base64url の頭 16 文字）を付けて読む（中身が変われば URL が変わり、CDN やブラウザの cache に古い絵が残らない）。置く側は `?v=` を読まずにファイルを返せばよい（本体は `?v=` が今の中身の印でなければ 404 にする）。
- パス: `<名前>.assets/` の中の相対パス（区切りは `/`）。`.`・`..`・空の区切り、`\`・`?`・`#`・`:`・`%`・空白は書けない。拡張子は小文字で、画像は `svg`・`webp`・`png`・`jpg`・`gif`・`avif`、動画は `mp4`・`webm`。背景の動画には動画、ほかの場所には画像だけ。
- ハッシュは定義の中にあるので、作者の署名が素材の中身まで守る。参照した素材が `spec.assets` に無い定義は不正。
- 書くのは手でなくてよい: 参照を書いて `ubichill install <world.yaml>` を実行すると、`<名前>.assets/` のファイルからハッシュを計算して `spec.assets` と `apiVersion` を書く。CI の `install --check` は、書いた値とファイルが食い違うと落ちる。本体のリポジトリのワールドは `--require-asset-files` で、ドライブのファイル名の素材もファイルを求める。`ubichill publish --out=<dir>` は素材も書き出す。
- 本体（このサーバー）に置くワールドの素材は、ドライブの素材だけ（パスは `<hash>.<webp|mp4|webm>`）。エディタの欄で上げた・選んだ素材がこの形で入る。`ubichill publish`（本体へ）は、ドライブの形でない素材を含むワールドを断る（`--out` で外部ホストに置く）。
- エディタでほかのワールドをコピーすると、含めた素材は元のワールドの隣の URL にする（このサーバーには中身が無いため）。
- 本体が配る場所: `GET /api/v1/authors/:handle/worlds/:name.assets/<パス>`。リポジトリのワールドはファイルをハッシュで確かめてから配り、DB のワールドはドライブ（`/api/v1/assets/<hash>.<拡張子>`）へ回す。SVG は、スクリプトを動かさない指定（CSP の sandbox）を付けて配る。

### 素材の置き場所（ドライブ）

エディタの画像・動画の欄の「アップロード」で、素材をこのサーバーに置ける（`POST /api/v1/assets`）。上げた素材は「ドライブから選ぶ」でほかのワールドでも使い回せる（設定の「ストレージ」と同じもの）。どちらもワールドに含める参照（`asset:<hash>.<拡張子>`）として入る。URL を直接入れてもよい。

- 画像: サーバーが作り直して配る（向きを直し・位置情報などのメタデータを消し・長い辺を 2048px に縮めた WebP）。送れるのは 10 MB までの JPEG・PNG・WebP・GIF・AVIF。GIF・動く WebP はコマを保った動く WebP にする（コマ 300 まで、全部のコマを合わせた画素数にも上限）。
- 動画: MP4・WebM を変換せずに置く（1 本 50 MB まで。形式は中身で確かめる）。位置情報・作成日時などのメタデータは、同じ大きさの空き箱で上書きして消す。範囲を分けた読み込み（Range）に答える。MOV・MKV と、字幕・位置情報などのトラック（映像・音声でないもの）や断片（断片にした MP4 の `moof`）の中の記録を消せない形の動画は受け付けない。
  - 変換しないので、映像の符号の中に入った情報（カメラが H.264・HEVC の SEI に書く撮影の設定など）は残る。気になるなら、書き出し直してから上げる。
- URL は中身のハッシュ + 拡張子（`/api/v1/assets/<hash>.webp`・`.mp4`・`.webm`）。同じ URL の中身は変わらない。だれでも読める（ほかのサーバーで開いたワールドからも）。
- 1 人が置ける合計はサーバーの管理者が決める（既定 200 MB。画像と動画で分けない）。設定の「ストレージ」で確かめて消せる。消すと、その素材を使うこのサーバーのワールドは、ほかの人のもの（複製したワールドなど）でも出なくなる（一覧の「使用中」は自分のワールドだけを見る）。
- このサーバーのどのワールド（下書き・公開した版）にも使われていない素材は、上げてから 7 日たつと消える。ほかのサーバーや GitHub Pages に置いたワールドからの参照は数えない。同じものを上げ直せば同じ URL が戻る。ほかのサーバーのワールドで使うなら、設定の「ストレージ」で自動で消すのを止める。

`thumbnail` は公開（作者の署名付きで出す）に必要。World Editor の公開・`ubichill publish`・本体の保存（署名付き）が、無ければ断る。下書きと署名の無い保存には求めない。読む側は、必要にする前に公開されたサムネイルの無いワールドも読む（一覧とポータルは印を出す）。16:9 で、真ん中に大事なものを置く（ポータルは真ん中を丸く切り取る）。

## 形式の版（`apiVersion`）

| 版 | 足したもの |
| --- | --- |
| `ubichill.com/v1alpha1` | 最初の形式 |
| `ubichill.com/v1alpha2` | ワールドに含める素材（`spec.assets`・`asset:<パス>`）、奥の層（Component の `overlay: backdrop`） |

- 書く側（エディタ・CLI）は、`v1alpha2` で足したものを使うときだけ `v1alpha2` と書く。使わないワールドは `v1alpha1` のままにし、古いサーバーでも読めるようにする（mod の lock の版 1・版 2 と同じ考え方）。
- 読む側は両方を読む。`v1alpha2` のものを使うのに `v1alpha1` と書いた定義は不正。知らない版は「新しい ubichill のワールドかもしれない」と知らせて断る。
- 項目を足すだけで古い読む側が読み飛ばせるもの（`backgroundVideo`・`parallax`・`core:image` の `motion` など）は、版を上げない。

## その他の `spec` フィールド（任意）

- `dependencies[]`：`{ name, source: { url?, author?, version? } }`。`url` があれば外部 mod（GitHub Pages 等）をその URL から取得し、無ければローカル（public mods）から解決する。mod の入手元ヒント。
  - `author`（`handle@domain`）は作者参照で追加した依存が持つ（`ubichill install @作者@サーバー/mod`・ブラウザの追加）。lock は版 2 になり、Host は署名の作者がこの作者と一致する mod だけを実行する。
  - `version` はいつも完全一致（`x.y.z`）で固定する。エディタ・`ubichill install`・`update` は `latest` を書かず、`latest` が残っていれば実際に使う版に書き換える（読む側は古いワールドのために `latest`・省略も受け付ける）。
- `permissions`：`{ allowGuestCreate: bool, allowGuestDelete: bool }`。
- `requires`：`{ protocol: number }`。ワールドが固定している ubichill の版（Host ⇔ mod のプロトコルの版 `PROTOCOL_VERSION`）。mod の版と同じく固定し、エディタの mod 管理か YAML で作者が上げたときだけ変わる。無いワールドは、エディタの保存・`ubichill install`・`update` が今の版で固定する。古い版に固定したワールドは、新しい Host でもそのまま古い版として動く（知らせない）。Host より新しい版のワールドだけ、入る前とエディタで「一部が動かない可能性」を知らせる（止めはしない）。

## 連合（他インスタンス／外部ホスト）

- ワールドを配信できる URL の例：
  - 本体がホストするワールド：`https://<host>/api/v1/authors/<ID>/worlds/<name>.yaml`（外部ホストと同じ形。共有 URL `https://<host>/@<ID>/<name>` も受け付ける）
  - GitHub の生 YAML：`https://raw.githubusercontent.com/<owner>/<repo>/<ref>/worlds/<name>.yaml`（`blob` URL も可、自動で raw 化）
- ほかの ubichill サーバーのワールドを一覧（グローバル）に出すには、管理者がコントロールパネルの「連合」でそのサーバーをフォローする。
- 受け手のインスタンスは URL を渡すだけでインスタンスを作成できる（`worldId` に id ではなく URL を渡す）。取得した定義は取り込み元（provenance）を `source`（`local`/`github`/`registry`/`remote-instance`/`url`）として保持する。

## 作者署名（`<world>.sig.json`）

- ワールドと同じ場所に兄弟ファイルとして置く（本体ホストも `.../worlds/<name>.sig.json` で同じ）。`ubichill publish --out` で生成する。
- 形式は mod と共通の作者署名（`format: "ubichill-signature"`・`version: 2`・`kind: "world"`。docs/PROTOCOLS.md）。作者アカウント（`author`）は必須で、正規の表記（`handle@domain`、ドメインは小文字）だけ。`subject` は `metadata.name`。
- 内容のハッシュ（`contentHash`）は `{ definition: <YAML をパースした生の値>, lock: <兄弟 lock の生 JSON | null> }` を正規化 JSON（RFC 8785 相当）にした sha256。
- 版 1 の署名（2026-10 より前の形式）は読まない。`ubichill publish` で署名し直す。
- ワールドの同一性は `ed25519:<公開鍵>/<metadata.name>`。URL が変わっても同じデータ・同じ鍵なら同じワールド。
- 署名に作者アカウント `author: handle@domain` を含めると、受け手は `https://<domain>/.well-known/webfinger?resource=acct:handle@domain` の links（rel `https://ubichill.com/ns/signing-keys`）から作者の鍵一覧 `{ account, issuedAt, keys: [{ publicKey, addedAt?, revokedAt? }] }` を取得し、署名鍵が取り消されていない鍵なら作者として表示し同一性を `acct:handle@domain/<metadata.name>` にする（鍵が変わっても変わらない）。一覧に無い・取り消された鍵なら作者は表示しない。
- 署名があって検証に失敗したワールドは解決を拒否する。
- **署名を検証できないワールド（未署名）は公開しない**：ワールド一覧・連合（global）一覧・プロフィール・インスタンス一覧に出さない。URL を直接指定すれば入れるが、入室前に確認を求める。
- 連合ピアの一覧に書かれた署名状態は信用せず、受け手が各ワールドを取得して検証する。
- サーバーは署名しない（鍵を持たない）。本体で作ったワールドも外部と同じく、作者が手元（ブラウザ・CLI）で「定義・lock」に署名し、`PUT /api/v1/worlds` に `{ yaml, lock, signature }` を一緒に送る（サーバーは中身を書き換えない。署名が通らなければ何も保存しない）。同じ作者・同じ `metadata.name` なら同じワールドの更新になる。エディタで `metadata.name` を変えると名前の変更（URL が変わり、以前の URL からもたどれる）。署名なしで送ると、公開中のワールドなら公開中の版を残して下書きになる。
- 公式ワールド（`worlds/`）は main に入ったら CI が公式アカウントで署名し（`ubichill publish worlds/*.yaml --out=worlds`）、イメージに同梱する。署名はコミットしない。ほかのリポジトリも同じ方法で公開できる（[CLI の README](../../packages/cli/README.md#ci-から公開する)。CI 用の認証情報の作り方）。
- 本体は YAML・lock・署名をファイル（DB）の生の値のまま配信する（既定値で補うと署名と一致しなくなるため）。

## 正準スキーマ

Zod スキーマが唯一の真実源：`packages/shared/src/schemas/world.schema.ts`（`WorldDefinitionSchema`）。互換性はこの `apiVersion` で管理する。
