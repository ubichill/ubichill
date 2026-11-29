---
"@ubichill/cli": minor
"@ubichill/loader": minor
---

ワールドに含めた素材（`asset:<パス>`・`<名前>.assets/`）に対応する。`ubichill install`・`update` は素材のファイルからハッシュを計算して `spec.assets` と `apiVersion` を書き（`--check` は食い違いで落ちる）、`verify` は素材の中身も確かめる。`--require-asset-files` を付けると、ドライブのファイル名の素材も手元のファイルを要る（本体のリポジトリのワールド用。`install`・`update`・`verify`）。`publish --out` は素材も書き出し、本体への公開は本体が配れない素材（エディタで上げたもの以外）を含むワールドを断る。`dev` は素材を配り（world.yaml の無いときも、奥の層の Component があれば v1alpha2 で作る）、`world build` は `--world-url` で素材の URL を決められる。`prefab add` は奥の層のプレハブを置くと版を上げ、`install @作者/mod`・`prefab` は素材の参照を書いただけのワールドに `ubichill install` の案内を出す。
