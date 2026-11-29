---
"@ubichill/shared": minor
"@ubichill/core-components": minor
---

ワールドに素材（画像・動画）を含められるようにする。参照は `asset:<パス>`、中身は YAML の隣の `<名前>.assets/<パス>`、ハッシュは定義の `spec.assets`（作者の署名が素材の中身まで守る）。読む側は、読んだワールドの URL から素材の URL を決める（`resolveAssetRefs`・`assetUrlOf`。GitHub の blob の URL は YAML と同じく raw の URL の隣。`toRawGitHubUrl` を backend から shared に移す）。URL には中身から作った `?v=`（`assetVersionOf`）を付ける。参照は前後の空白を除いて読む（core:image の src と同じ）。形式の版 `ubichill.com/v1alpha2` を足し、素材・奥の層（`overlay: backdrop`）を使うワールドだけこの版で書く（`worldApiVersionFor`・Entity を置き換えて版を付け直す `withInitialEntities`）。エディタの `withDriveAssets` は変えるものが無ければ同じ値を返し、`assets` の位置と並びを保つ。知らない版は、新しい ubichill のワールドかもしれないと知らせて断る。
