---
"@ubichill/shared": minor
"@ubichill/backend": minor
"@ubichill/db": minor
---

ワールドの素材に動く画像と動画を足し、エディタの画像の欄から「ドライブ」（設定の「ストレージ」）の素材を選べるようにする。

- 動く画像（GIF・動く WebP）は、作り直しでコマを保った動く WebP にする（コマ 300 まで・全部のコマの画素数 6000 万まで。GIF は可逆も作って小さい方）。プロフィール画像は今まで通り最初のコマだけ。
- 動画（MP4・WebM、1 本 50 MB まで）は変換せずに置く。形式は中身の先頭で決め、位置情報などのメタデータを同じ大きさの空き箱で上書きして消す（MP4 は再生に要らない箱を `free` に・映像と音声でない track の標本を 0 に・作った日時を 0 に、WebM は `Tags`・`Attachments`・`Info` の `Title`・`DateUTC` を `Void` に）。MOV・MKV は断る。
- URL は `/api/v1/assets/<hash>.<webp|mp4|webm>`。配信は Range（206・416・`If-Range`）に答え、DB から 1 MB ずつ読む。`world_assets` に `content_type`・`animated` を足し、`bytes` を `STORAGE EXTERNAL` にする（マイグレーション 0051）。同時に受け取るアップロードを本文を読む前に絞る（動画は backend 1 台で 1 本ずつ）。
- 使われていない素材の掃除は、どの拡張子の URL でもハッシュが定義に出てくれば使われているとみなす（`WORLD_ASSET_REFERENCE_PATTERN`）。
- 設定の「ストレージ」に動画・動く画像も出す（`StoredFile` の `kind` に `world-animated-image`・`world-video`）。容量は画像と動画で 1 つ。
- shared: `worldAssetPath(hash, contentType)` は形式を取る。`WORLD_ASSET_FORMATS`・`worldAssetFileOf`・`worldAssetMediaOf`・`worldAssetFileKind`・`storedFileMedia` を足し、`WORLD_ASSET_CONTENT_TYPE` を消す。`WorldAsset` に `contentType`・`animated`。
