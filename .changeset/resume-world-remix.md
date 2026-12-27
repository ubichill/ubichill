---
"@ubichill/shared": minor
"@ubichill/backend": minor
"@ubichill/core-components": patch
"@ubichill/bff": minor
"@ubichill/e2e": patch
---

Ubichill Home の看板から、保存したリミックスの続きを開けるようにした。新しく作るときは自分のワールドと重ならない表示名を提案する。「自分のワールド」ではリミックスをツリーで表示し、以前からある同名のワールドも更新日時と共有先で区別できる。

リミックス元は、作成時にワールドの定義の `metadata.remixOf` に URL と表示名で書き、ワールドの詳細と本人の一覧に出す。既存のワールドや署名は変更しない。
