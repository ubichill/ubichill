---
'@ubichill/core-components': minor
'@ubichill/shared': minor
'@ubichill/sdk': minor
'@ubichill/cli': minor
---

動画のファイルを流す本体の部品 `core:video` を足し、`core:media`（mod が参照で指して動画を描く場所）を無くした。

- `core:video`: `src`（上げた動画・外のサイトの動画のファイル・`asset:<パス>`）・`fit`・`loop`・`sound`。見る人ごとに流れる。YouTube などのページの URL は断る。
- `core:media` を無くした。前の版のワールドの `core:media` は知らない本体の部品として残し、何も描かない。mod の動画は `mediaTargets` で自分の枠に描く。
- SDK: `Ubi.runtime.supports('media:surface')` は常に false（型は残す）。
- CLI: `component: 'core:media'` を指す参照フィールドがあればビルドを止める。
