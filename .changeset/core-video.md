---
'@ubichill/core-components': minor
'@ubichill/shared': minor
'@ubichill/sdk': minor
'@ubichill/cli': minor
'@ubichill/bff': minor
---

動画のファイルを流す本体の部品 `core:video` を足し、`core:media`（mod が参照で指して動画を描く場所）を無くした。

- `core:video`: `src`（上げた動画・外のサイトの動画のファイル・`asset:<パス>`）・`fit`・`loop`・`sound`。見る人ごとに流れる。音は、見る人がページを操作したとブラウザが数えてから出す。YouTube などのページの URL は、エディタと公開で動画プレイヤー（mod）へ案内する（ワールドを読むときは断らない）。
- `core:media` を無くした。前の版のワールドの `core:media` は知らない本体の部品として残し、何も描かない（エディタは「無くなった部品」と代わりを知らせる）。mod の動画は `mediaTargets` で自分の枠に描く。`core:media` を指す前の版の mod（動画プレイヤー 4.x）は動画が映らず、Host が mod の更新を促す。
- 公開済みの manifest のプレハブにある知らない `core:*`（`core:media` など）は、読む側では断らない（動画プレイヤー 4.1.0 を読み続けられる）。作る側（`ubichill build`）だけが断る。
- SDK: `CORE_COMPONENT_TYPES` に `video` を足した。`media` は名前だけ残し（Host は描かない）、`Ubi.runtime.supports('media:surface')` は常に false。
- CLI: `component: 'core:media'` を指す参照フィールドがあればビルドを止める（データだけの型も）。
- mod の動画（`Ubi.media`）: 読み込みの許可を待つ間も、見せる・隠すをすぐ効かせる（続けて destroy すると、空の黒い面が見せたまま残っていた）。destroy した面は隠し、同じ面にもう一度読み込めるようにした（destroy の後の load が待ったままになっていた）。
