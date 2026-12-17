# プロトコルと互換の規則

Ubichill の約束ごと（プロトコル・データの形式・API）を、**だれが・どこに・どれだけ長く持つか**で 4 種類に分け、種類ごとに互換の扱いを決める。
互換を残すかどうかを場当たりで決めない。新しい約束ごとを作るときは、まずどの種類かを決めてここに足す。

| 種類 | 例 | 持つ人・場所 | 互換の扱い |
| --- | --- | --- | --- |
| A. 外に出るデータ | 署名・mod の lock・ワールドの YAML・サービストークン | 作者のリポジトリ・GitHub Pages・他のサーバー・外部サービス（こちらは消せない） | 形式に版を付ける。**作る側だけ新しくし、読む側は出したことのある版を読み続ける**。読む処理は 1 か所 |
| B. 公開している SDK とプロトコル | `ubichill`（npm）・Host ⇔ Worker の `PROTOCOL_VERSION` | 作者がビルドした mod の中 | semver。足すときは版を上げ、消すときは互換の最小の版も上げる（CI が確かめる） |
| C. サーバーの間の API | WebFinger・作者の鍵の一覧・ワールドの配信・連合の一覧（`scope=local`）・連合（AP 面・部屋 RPC 面） | 版の違う他のサーバー | 足すだけ。意味を変えるときは新しい道（パス・パラメーター）を足す |
| D. 内部の API | フロント ⇔ backend（`/api/v1/users/me/...` など）・フロント ⇔ Go のインスタンス（`protocol/instance`） | 同じリポジトリからデプロイ | **互換を残さない**。対応するフロントも一緒に配信し、古いタブはフロントの更新を検知して読み込み直す（`VersionSkewGuard`） |

非推奨（deprecated）の API は作らない。D は版のずれの検知で不要にし、A・B・C は最初から「足すだけ」で設計する。

## A. 外に出るデータ

| 形式 | 版 | 定義 | 置き場所 |
| --- | --- | --- | --- |
| ワールドの定義 | `apiVersion: ubichill.com/v1alpha1` / `v1alpha2` | `shared/schemas/world.schema.ts`・`shared/world/assetRefs.ts` | `<world>.yaml`（含めた素材は `<world>.assets/`） |
| mod の lock | `lockVersion: 1` / `2` | `shared/schemas/modLock.schema.ts` | `<world>.lock.json`（`v<版>/lock.json` はその 1 項目 `ModLockEntry`） |
| mod の manifest（プレハブを含む） | 版なし（項目を足すだけ） | `shared/schemas/mod.schema.ts`（`ModVersionedManifestSchema`）・`shared/mod/prefab.ts` | `v<版>/manifest.json`（lock が hash で固定） |
| mod の取得先（カタログの項目） | 版なし | `shared/mod/packageRef.ts`（`PackageDescriptorSchema`） | 作者のサーバーの `/api/v1/authors/:handle/mods/:id` |
| 配置したプレハブの出典 | 版なし | `shared/schemas/world.schema.ts`（`PrefabLinkSchema`） | ワールドの Entity の `prefab` |
| 作者署名（ワールド） | `version: 2`・`kind: 'world'` | `shared/signature/envelope.ts`（内容のハッシュは `shared/world/identity.ts`） | `<world>.sig.json` |
| 作者署名（mod） | `version: 2`・`kind: 'mod'` | `shared/signature/envelope.ts`（内容のハッシュは `shared/mod/modSignature.ts`） | `v<版>/lock.sig.json` |
| サービストークン | JWT（EdDSA） | `shared/mod/serviceToken.ts` | 外部サービスへ渡す |
| CLI・CI の認証情報 | `version: 1` | `cli/src/credentials.ts` | `~/.config/ubichill`・CI の Secret |

### mod の lock（版 1・版 2）

- **版 1**: `{ lockVersion: 1, mods: { <modId>: ModLockEntry } }`。項目に `author` を持てない。
- **版 2**: `{ lockVersion: 2, mods: {}, packages: { <modId>: ModLockEntry } }`。作者参照で追加した依存（`author` を持つ項目）が 1 つでもあれば版 2 で書く。
  旧 Host は `mods` だけを読むので、`mods` を空にして作者の照合を知らない Host では lock が無いものとして実行させない。
- 読む側は両方を読み続ける（`lockedMods`）。版 2 で `mods` に項目がある、版 1 に `packages`・`author` がある lock は不正として拒否する。
- ワールドを公開したときの lock で、選ばれた mod を再ビルドなしで動かし続ける。配布物の欠落や整合性の不一致を検出したときは、対象の mod と取得・検証の結果を知らせる。版を上げるのはワールドの作者が明示的に更新したとき。mod が使う SDK とプロトコルは B の規則の範囲で動かし続ける。B の例外（`core:media` を無くした件）で映らなくなった mod（動画プレイヤー 4.x）は、ワールドの作者が lock を更新するまで直らない。

### ワールドの定義（v1alpha1・v1alpha2）

- **v1alpha1**: 最初の形式。
- **v1alpha2**: ワールドに含める素材（`spec.assets` と `asset:<パス>` の参照。中身は `<world>.assets/<パス>`）と、奥の層（`overlay: backdrop`）を足した。どちらも古い読む側が断る値なので版を上げた。
- 書く側は、v1alpha2 で足したものを使うときだけ v1alpha2 で書く（`worldApiVersionFor`）。使わないワールドは v1alpha1 のままで、古いサーバーでも読める。
- 例外（版を上げずに意味を変えたもの）: 同じ Entity にボタンにした UI の無い `core:warp`・`core:switch` は、標準のボタンを出さなくなった（2026-12-01）。出てから 8 日で公式のワールドに無く、エディタが知らせて「ボタンを足す」で直せる。理由は [world-building の決めたこと](design/world-building.md)。
- 読む側は両方を読み続ける。v1alpha2 のものを使う v1alpha1 の定義は不正として断る。知らない版は、新しい ubichill のワールドかもしれないと知らせて断る。
- 古い読む側が読み飛ばせる項目（知らない項目を捨てて読むもの）を足すときは、版を上げない。
- v1 を書き始めるのは、[ワールド作成の設計](design/world-building.md#定義参照実行) の部品定義、ボタンイベント、データの文字表示が揃った後。alpha の間も公開済みの YAML と lock を読み続ける。v1 前に読み込みの互換を切る例外は、影響する定義と移行手段を示して個別にレビューし、この節に記録する。

### 作者署名の形式（版 2）

ワールド・mod など、作者が署名するものはすべてこの 1 つの形式（封筒）で署名する。種類を足すとき（購入の証明など）も `kind` を足すだけにする。
版 1（ワールドと mod で別々だった形式）は、ワールドを作っていたのが私たちだけだったので読み続けずに署名し直した（2026-10）。

```json
{
  "format": "ubichill-signature",
  "version": 2,
  "kind": "world",
  "alg": "ed25519",
  "publicKey": "<base64url>",
  "author": "alice@example.com",
  "subject": "my-world",
  "subjectVersion": "1.0.0",
  "contentHash": "sha256-...",
  "signature": "<base64url>"
}
```

- **対象**: `kind` だけが違う（`world` / `mod`、今後 `license` など）。`contentHash` の求め方は種類ごとに決める（ワールドは `{ definition, lock }`、mod は lock の実行内容）。
- **署名する値**: `signature` 以外の全項目の正規化した JSON（RFC 8785 相当）。`format` と `kind` が入るので、別の種類・別の用途の署名として使い回せない。
- **作者**: 必須。正規の表記（`handle@domain`、ドメインは小文字）だけ。作者の無い署名は作らない。
- **検証の順番（どの種類も同じ）**: 形式を読む → 対象と内容のハッシュを照らす → 元のバイト列で署名を照合する → 作者の鍵を確かめる（`authorKeyDirectory`）。
- **CI**: 形式の固定のために、決まった鍵で作った署名の例（`shared/signature/vectors.v2.json`）を置き、`loader/src/signatureVectors.test.ts` が本物の Ed25519 で、いつまでも検証できることと、同じ鍵から同じバイト列ができることを確かめる。署名する値の作り方を変えると落ちる。形式を変えるときは版を上げ、新しい版の例を足す（古い版の例は残す）。

## B. 公開している SDK と Host ⇔ Worker のプロトコル

- コマンド・イベントの一覧は `shared/mod/protocol.contract.ts` に版ごとに残す。`protocol.contract.test.ts` が今の定義と照らし合わせる。
- 足す: `PROTOCOL_VERSION` を +1 し、契約に新しい版を足す。消す・意味を変える: さらに `MIN_COMPATIBLE_PROTOCOL_VERSION` を上げる。どちらも忘れると CI が落ちる。
- **CI が見るのはコマンド・イベントの名前の増減だけ**。ペイロードの型や意味を変えたこと（項目を必須にした・単位を変えたなど）は検知しない。
  `shared/mod/protocol.ts` と `shared/mod/types.ts` のペイロードの型を変える PR は、互換を壊していないかをレビューで確かめる。
- 名前が増えなくても、**古い Host が黙って捨てる意味をペイロードに足したとき**（例: v6 の `EVENT_EMIT` の `ref`）は足す変更として扱い、
  `PROTOCOL_VERSION` を +1 して契約に同じ名前の版を足す。あわせて `Ubi.runtime` の機能（`RuntimeFeature` と `HOST_FEATURE_PROTOCOL`）を足し、
  mod が古い Host を見分けて切り替えられるようにする。
- **版を持つのは作った物の側だけ**: SDK は mod の配布物に組み込まれるので、ワールドが mod を lock で固定すれば SDK も固定される。Host は常に最新で、古い mod・古いワールドを古い版のまま動かし続ける（足すだけなので、古い版向けの動きはそのまま残る）。
  ワールドは ubichill の版を `spec.requires.protocol` に固定し（mod の版と同じく、上げるのは作者）、Host より新しい版のワールドだけ入る前に知らせる（`shared/world/requirements.ts`）。
  互換を切る変更（`MIN_COMPATIBLE_PROTOCOL_VERSION` を上げる）をするときは、それより前の版に固定したワールドを古い版として動かす処理も一緒に入れる。
- **mod の見た目の画像**: manifest の `thumbnail`（mod）・Component の `thumbnail`・プレハブの `thumbnail` は、どれも `assetIntegrity` に載ったアセットを指す（足した項目。古い Host は読み飛ばす）。読む側は hash を確かめてから出す（`frontend/src/lib/mods/previewImage.ts`）。
- **部品の種類**: Component の `category`（`visual`・`script`・`data`）。足した項目で、古い Host は読み飛ばす。manifest の schema では値を制限せず、知らない値は書いていないものとして読む（種類を足しても、古い Host が mod ごと断らない）。書き間違いは build で止める。
- **mod の説明**: manifest の `description`（`package.json` の `ubichill.description`）。足した項目で、古い Host は読み飛ばす。長さはビルドで確かめ（500 文字まで）、manifest の schema では制限しない（長い説明の mod が読み込めなくなるため）。
- **公開した mod の版は配り続ける**: Host のイメージは、公開済み（gh-pages）の版を `scripts/restore-published-mods.mjs` で戻してからビルドする。リポジトリから外した mod の版も残る。
- ワールド形式の alpha と v1 にかかわらず、SDK にはこの節の互換規則を適用する。Host を変えたときに古い mod が動くかは、次の分担で確かめる。
  - CI: 公開済みの mod の版の中身が変わらないこと（`check-published-mods`）、公式のワールド（`worlds/`）の lock が今のビルドと合うこと、preview のスモークで公式のワールドに入って操作できること。
  - 人: それより古い版の mod と、ほかの作者のワールドへの影響は、Host を変える PR のレビューで確かめる。古い版の mod を固定した見本のワールドを e2e に足すのは、ワールド形式を v1 にする前（[実装する順番](design/world-building.md#本体とワールド作成の-pr-順) の 8）。
- SDK のビルド結果が変わったのに changeset が無ければ落ちる（`scripts/check-npm-drift.mjs`）。
- **例外（意味を消したのに `MIN_COMPATIBLE_PROTOCOL_VERSION` を上げなかったもの）**: 本体の部品 `core:media`（mod が参照で指して動画を描かせる場所）を無くした（2026-12-01）。上げると今の mod をすべて断ることになり、使っていたのは動画プレイヤー 4.x だけで、5.0.0（自分の枠に描くスクリーン）に移した。前の版の mod を起動すると Host が「mod を新しい版にしてください」と知らせる。SDK の名前（`CORE_COMPONENT_TYPES.media`・`Ubi.runtime` の `media:surface`）は消さずに残す（`media:surface` は常に false）。読む側は、前の版のワールド・公開済みのプレハブの `core:media` を知らない本体の部品として残す。理由は [world-building の決めたこと](design/world-building.md)。

## C. サーバーの間の API

| API | 使う側 |
| --- | --- |
| `GET /.well-known/webfinger` | 作者を確かめる他のサーバー・ブラウザ |
| `GET /api/v1/authors/:handle/signing-keys` | 同上（`Access-Control-Allow-Origin: *`） |
| `GET /api/v1/authors/:handle/worlds/:name.yaml`（`.lock.json`・`.sig.json`） | ワールドを読む他のサーバー。DB のワールドには公開範囲のヘッダー `Ubichill-World-Visibility: private\|public` を付け（`Access-Control-Expose-Headers` にも入れる）、`private` なら読む側のサーバーはそのワールドの部屋を作らせない。無い・知らない値はパブリック（ヘッダーを知らない古い版のサーバーは守らない） |
| `GET /api/v1/authors/:handle/mods`（`?offset=`）・`/api/v1/authors/:handle/mods/:id` | 作者参照を解決するブラウザ・CLI（`PackageDescriptor` を返す。`Access-Control-Allow-Origin: *`）。WebFinger の rel `https://ubichill.com/ns/mods` から辿る |
| `GET /api/v1/mods?q=…&offset=…` | `ubichill search`・ブラウザの検索・連合のピア（このサーバーの公開 mod だけを返す。`?scope=global` はこのサーバーの画面向けで、フォロー中のサーバーの mod を返す。検索語はピアへ送らず、ピアの一覧を検索語なしで取って絞る） |
| `GET /api/v1/worlds?scope=local` | 連合のピア（このサーバーのワールドだけを返す） |
| `GET /api/v1/service-tokens/keys` | サービストークンを検証する外部サービス |
| `GET /.well-known/nodeinfo`・`/nodeinfo/2.1` | ubichill のサーバーかを確かめるほかのサーバー |
| `GET /ap/actor`・`/ap/users/:id`（`/outbox`・`/followers`・`/following`・`/collections/featured`・`/featured/:key`） | 連合の actor の文書（鍵は FEP-521a の Multikey と、ほかの実装向けの RSA の `publicKey`） |
| `POST /ap/inbox`・`/ap/users/:id/inbox` | 連合の知らせ（AS2 の activity。RFC 9421 の署名付き。Mastodon・Misskey などからは draft-cavage の署名で Follow・Undo を受ける） |
| `GET /ap/instances/:id`・`POST /federation/v1/...` | 連合の部屋 RPC（入室・招待の権利・見えるか・現在地・フレンドか） |

### 連合（federation v1）

設計は [design/federation.md](design/federation.md)、形は `shared/src/federation/`。

- 版は `FEDERATION_VERSION`（NodeInfo の `metadata.ubichill.federation.version`）。機能は Application actor の `implements`（FEP-844e）で告知し、
  使う前に相手が告知しているかを見る。機能を足すときは URI（`FEDERATION_FEATURES`）を足す。
- 受けるときは知らない activity の型・知らない項目を捨てる（202。`.strict()` にしない）。部屋 RPC の本文も同じ。
- 署名の形（RFC 9421 の ubichill プロファイル: Ed25519・`sig1`・含める項目・時刻の幅）を変えるときは、新しいラベル・`alg` を足して
  両方を受ける期間を置く。今の形は RFC 9421 付録 B.2.6 と RFC 9530 の値でテストで固定している（`backend/src/services/federation/transport/httpSignature.test.ts`）。
- id の形（`/ap/users/<ユーザー ID>`・`/ap/instances/<部屋 ID>`）はほかのサーバーが持つので変えない。
- ほかの実装（Mastodon・Misskey など）とは draft-cavage の `rsa-sha256` で話す（keyId は `<actor>#main-key`）。受けるのは inbox だけ。
  形は `shared/src/federation/fediverse/cavageSignature.ts`、送受信の往復は `backend/src/services/federation/transport/cavage.test.ts` で固定している。

## D. 内部の API

内部 API を変えるときは、対応するフロントも一緒に配信する。変更の無いイメージはビルドし直さないため、フロントと backend のコミットは一致しないことがある。
開いたままの古いタブは、`VersionSkewGuard` がフロントのビルドに同梱した `/version.json` と比べ、更新が配信されていれば、入力中の画面を除くインスタンスの外ではすぐ、中では知らせてから読み込み直す。
API の `/api/version` は診断用で、再読み込みで画面が更新されるかの判定には使わない。`version.json` はキャッシュさせない。
そのため内部の API は、互換を残さずに変えてよい（Host の内部の実装は後方互換性に囚われない、という AGENTS.md の方針の前提）。

インスタンスのプロトコル（`protocol/instance`）も D で、イベントを足す・消すときに互換の層を作らない。
`protocolVersion` を上げると古いタブは入室そのものを確定した失敗にするので、上げるのは接続・入室の手順やフレームの形を変えたときだけにする（イベントの増減では上げない）。
例: `server:notice`（その場だけの知らせ）はイベントを足しただけなので上げない。古いタブは知らないイベントを読み飛ばし、新しいタブも知らない `kind` を読み飛ばす。

ただし Go のインスタンスはフロント・backend と別のイメージで、別々にデプロイされる（新しいフロントが古い Go に繋ぐ時間も、その逆もある）。
`VersionSkewGuard` は Go の版を見ないので、**今あるイベントの配り方を変えるときは `world:join` の `features` で宣言させ、宣言した接続にだけ新しい形で送る**。
宣言しない接続には今の形を送り続ける（外部の実装・e2e の `apiSmoke` もこちら）。宣言を足すのはイベントの増減と同じ扱いで、`protocolVersion` は上げない。
例: `cursors:batch`（カーソルを `cursors:moved` でまとめて受ける。`protocol/instance/README.md` の「受け取れる形の宣言」）。

`ubichill dev` の SSE（`/__ubichill/events`）も D。dev サーバーと world.html は同じ CLI に入っていて版がずれない（形は `shared/world/devEvents.ts` だけで決める）。

通知の API（`/api/v1/notifications`・SSE）も D。通知の形（`shared/notification/activity.ts`）は ActivityStreams 2.0 に寄せてあるが、
ほかのサーバーと送り合うのは連合の activity（C）で、通知はそれを受けたサーバーが自分の利用者に見せる形（D）として分けている。

## 設計の規則を CI で守る

`scripts/architecture.mjs`（`pnpm check:architecture`）が、次の規則を全ソースに当てる。規則ごとに理由を持つ。

| 規則 | 守るもの |
| --- | --- |
| `host-runs-mods-without-backend` | Host は SNS backend の無い `world.html` でも mod を動かす（mod の経路から Host の API を呼ばない） |
| `world-app-closure` | `world.html` から辿れるコード（`src/world`・`src/worldApp`）は SNS（認証・router・backend API）を読み込まない。間接の import も含めて辿る |
| `shared-is-pure` | shared は Node・DOM・ネットワークに依存しない（ブラウザ・backend・CLI が同じ規則を使う） |
| `loader-main-is-browser-safe` | loader の既定の入口はブラウザで読める |
| `backend-runs-built-packages-only` | backend はソースのまま配るパッケージに依存しない |
| `mods-use-public-sdk-only` | mod は公開パッケージ `ubichill` だけに依存する |
| `signatures-in-one-place` | Ed25519 の照合は shared の署名・鍵の証明の部品（`signature/envelope.ts`・`world/identity.ts`・`publishing/cliAuth.ts`・連合の HTTP の署名 `federation/ubichill/httpSignature.ts`）の中だけ |

規則を足すときは、何を守るのかを `why` に書く。
