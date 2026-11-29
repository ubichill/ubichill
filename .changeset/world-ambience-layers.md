---
"@ubichill/shared": minor
"@ubichill/core-components": minor
"@ubichill/sdk": minor
---

ワールドに奥行きと動きを足す。奥の層（`overlay: 'backdrop'`。ワールドの後ろの画面全体、背景を描く mod に使う）、Entity の視差（`parallax`。見た目だけで当たり判定は transform のまま）、背景の動画（`environment.backgroundVideo`。最後から最初に戻るつなぎ目を `backgroundVideoFade` 秒でなめらかにできる）と背景の動く速さ（`environment.backgroundParallax`）、素材の URL（サムネイル・背景の画像と動画・`core:image` の `src`）にワールドの URL を基準にした相対 URL（`/`・`./`・`../` で始まる）を書けるようにし、読むときに解決する（`resolveWorldAssetUrls`）。`core:image` の動き（`motion`: ゆれる・ふわふわ・呼吸・ゆらめき）。設定の「表示」に「ワールドの動き」（動きを減らす。既定は OS の設定に従う）を足し、止めると絵の動き・動画・視差が止まる。
