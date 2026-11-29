---
"@ubichill/shared": minor
"@ubichill/backend": minor
"@ubichill/db": minor
---

ワールドの素材に動く画像と動画を足し、エディタの画像の欄から「ドライブ」（設定の「ストレージ」）の素材を選べるようにする。

- 動く画像（GIF・動く WebP）は、作り直しでコマを保った動く WebP にする（コマ 300 まで・全部のコマの画素数 6000 万まで。GIF は可逆も作って小さい方）。プロフィール画像は今まで通り最初のコマだけ。
- 動画（MP4・WebM、1 本 50 MB まで）は変換せずに置く。形式は中身の先頭で決め、位置情報などのメタデータを同じ大きさの空き箱で上書きして消す（MP4 は再生に要らない箱を `free` に・mdat の中の映像と音声の標本の外を 0 に・作った日時と hdlr の名前と映像の compressorname を 0 に、WebM は `Tags`・`Attachments`・`Chapters`・`Info` の `Title`・`DateUTC`・ファイル名・トラックの名前を `Void` に・前からある `Void` の中身を 0 に）。MOV・MKV、映像・音声でないトラックの入った WebM、消せない記録（映像・音声でないトラック・`iloc`・`moof` の中の `udta`・`meta`）のある断片にした MP4 は断る。細工したファイルで時間とメモリを使わせないよう、箱・要素・表・書き換えの数に上限を掛け、検査と DB への書き込みは 1 本ずつにする。
- URL は `/api/v1/assets/<hash>.<webp|mp4|webm>`。配信は Range（206・416・`If-Range`）に答え、DB から 1 MB ずつ読む（長く cache させる頭は中身を読めてから付ける）。`world_assets` に `content_type`・`animated` を足し、`bytes` を `STORAGE EXTERNAL` にする（マイグレーション 0051。`content_type` の既定値はローリング更新のために残す）。
- アップロードは本文を読む前に絞る: 同時に受け取る数（動画は backend 1 台で 3 本・1 人 1 本、全部で 1 人 2 つ）、容量に入らない動画は先に 409、本文が大きさに見合う時間で届かなければ 408。
- 使われていない素材の掃除は、どの拡張子の URL でもハッシュが定義に出てくれば使われているとみなす（`WORLD_ASSET_REFERENCE_PATTERN`）。
- 設定の「ストレージ」に動画・動く画像も出す（`StoredFile` の `kind` に `world-animated-image`・`world-video`）。容量は画像と動画で 1 つ。
- shared: `worldAssetPath(hash, contentType)` は形式を取る。`WORLD_ASSET_FORMATS`・`worldAssetFileOf`・`worldAssetMediaOf`・`worldAssetFileKind`・`storedFileMedia` を足し、`WORLD_ASSET_CONTENT_TYPE` を消す。`WorldAsset` に `contentType`・`animated`。
