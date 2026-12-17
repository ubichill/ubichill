---
"@ubichill/sdk": minor
"@ubichill/shared": minor
"@ubichill/cli": minor
---

Component の種類 `category`（`'visual'` 見た目・`'script'` スクリプト・`'data'` データ）を足した。

- Worker の `config.category` で書くと manifest に入り、World Editor の部品の一覧（コンポーネントの追加・アセット欄）が種類の見出しで分かれる。ヒエラルキーでは、見た目の部品が無い Entity にスクリプト・データの印を出す。書かなければ描き方から決まる（`dataOnly` はデータ、描くものは見た目、描かないものはスクリプト）。
- 種類は見せ方だけで、動きや権限は変えない。manifest の schema は値を制限せず（種類を足しても古い Host が mod ごと断らない）、`ubichill build` が 3 つ以外の値を止める。
- shared に `COMPONENT_CATEGORIES`・`ComponentCategory`・`isComponentCategory` を足した。
