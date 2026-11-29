---
"@ubichill/sdk": minor
"@ubichill/shared": minor
"@ubichill/cli": patch
---

mod がフィードを読む `Ubi.feed` と、見る人にほかのインスタンスへ移るかを尋ねる `Ubi.portal` を追加し、Host ⇔ Worker のプロトコルを v9 にした（古い Host には `Ubi.feed`・`Ubi.portal` 自体が無いので、`Ubi.runtime?.supports('feed')`・`supports('portal')` で確かめてから使う）。

- `await Ubi.feed.read('instances.lively', { limit })` で、このサーバーの今にぎわっているインスタンス（`{ id, worldId, worldName, thumbnail?, people, capacity }` の人数の多い順）を読む。mod が読めるのは公開のフィードだけで、件数は Host が 1〜上限（`instances.lively` は 20、既定 5）に収める。読めない画面（world.html）は `FEED_UNAVAILABLE`、知らない名前・個人のフィードは `FEED_NOT_ALLOWED`、通信の失敗・時間切れは `FEED_READ_FAILED`。
- `await Ubi.portal.open(instanceId, { label })` で本体の確かめる画面を出し、見る人が選べばそのインスタンスへ移る。移らずに流れが終わったら解決し、移ったときは mod も止まるので解決しない。行き先はこのサーバーのインスタンスの ID だけ（`PORTAL_INVALID_INSTANCE`）。確かめる画面はページに 1 つで、同じ mod は前の流れが終わってから 3 秒は頼めない（`PORTAL_BUSY`）。移れない画面（world.html・エディタのプレビュー）は `PORTAL_UNAVAILABLE`。確かめる画面には本体が引いた行き先のワールドの名前を先に出し、`label` は引けないときだけ使う。
- 権限 `feed:read`・`portal:travel`（どちらも safe）を足した。`ubichill build` は `Ubi.feed`・`Ubi.portal` を使う Component にこれらの権限を付ける。
- 型 `FeedName`・`FeedItem`・`FeedItems`・`LivelyInstance`・`FeedReadOptions`・`PortalOpenOptions` を公開する。
