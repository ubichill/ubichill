---
"@ubichill/cli": minor
"@ubichill/loader": minor
---

ワールドに含めた素材（`asset:<パス>`・`<名前>.assets/`）に対応する。`ubichill install`・`update` は素材のファイルからハッシュを計算して `spec.assets` と `apiVersion` を書き（`--check` は食い違いで落ちる）、`verify` は素材の中身も確かめる。`publish --out` は素材も書き出し、本体への公開は本体が配れない素材（エディタで上げたもの以外）を含むワールドを断る。`dev` は素材を配り、`world build` は `--world-url` で素材の URL を決められる。
