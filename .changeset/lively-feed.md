---
"@ubichill/core-components": minor
"@ubichill/shared": minor
"@ubichill/backend": minor
"@ubichill/e2e": patch
---

フィード（本体が配る、ワールドから読める情報）を足す。最初のフィードは「にぎわっているインスタンス」（`instances.lively`: このサーバーの、だれでもそのまま入れるインスタンスのうち 2 人以上いるものを人数の多い順に）で、`GET /api/v1/feeds/instances.lively` でログインせずに読める。データの部品 `core:feed` を足し、UI・テキスト・イメージ・ポータルが `source`・`item` で指して、その何件目かを見せる・行き先にする（テキストは `{worldName}` などを差し込む。指した件が無ければ描かない。ポータルは `world` へ）。フィードは公開と個人に分け、mod が読めるのは公開のものだけ（docs/design/feeds.md）。preview のスモークでフィードの API を確かめる。
