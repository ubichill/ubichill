---
"@ubichill/shared": minor
"@ubichill/core-components": minor
---

ワールドに素材（画像・動画）を含められるようにする。参照は `asset:<パス>`、中身は YAML の隣の `<名前>.assets/<パス>`、ハッシュは定義の `spec.assets`（作者の署名が素材の中身まで守る）。読む側は、読んだワールドの URL から素材の URL を決める（`resolveAssetRefs`・`assetUrlOf`）。形式の版 `ubichill.com/v1alpha2` を足し、素材・奥の層（`overlay: backdrop`）を使うワールドだけこの版で書く（`worldApiVersionFor`）。知らない版は、新しい ubichill のワールドかもしれないと知らせて断る。
