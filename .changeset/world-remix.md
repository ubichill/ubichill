---
"@ubichill/core-components": minor
"@ubichill/sdk": minor
"@ubichill/bff": minor
"@ubichill/e2e": patch
---

本体の部品 `core:remix`（リミックス）を足す。押すと、このワールドのコピーを押した人の新しいワールドとして編集画面で開く。行き先は書けず、作者が置くことがコピーを勧める印になる（`label` は読み上げの名前だけ）。ワープ・スイッチと同じく自分ではボタンを描かず、同じ Entity のボタンにした UI で押す。エディタは足すときに「コピーして編集」のボタンも用意する。ポータルと同じく部屋を出るスクリプトなので、1 つのボタンで動くのは並びの最初の 1 つだけ。SDK の `CORE_COMPONENT_TYPES` に `remix` を足した。preview のスモークで、Home の看板のボタンから Home のコピーがエディタで開くことを確かめる。
