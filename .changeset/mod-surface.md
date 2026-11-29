---
"@ubichill/sdk": minor
"@ubichill/shared": minor
"@ubichill/cli": patch
---

mod が自分の Component の箱に描く面 `Ubi.surface` を追加し、Host ⇔ Worker のプロトコルを v8 にした（古い Host には `Ubi.surface` 自体が無いので、`Ubi.runtime?.supports('surface')` で確かめてから使う）。

- `await Ubi.surface.open()` で Host が箱に `<canvas>` を置き、`transferControlToOffscreen()` した `OffscreenCanvas` を Worker に移す。2D・WebGL・WebGL2 で描ける（three.js も動く）。`surface.onFrame((frame) => ...)` は Worker の中で毎フレーム呼ばれ、Host には何も送らない（Worker に `requestAnimationFrame` が無ければ Host の tick で回す）。
- 大きさ（箱 × devicePixelRatio。比は 2 まで・画素数は 4K 相当まで）と止める合図（タブが裏・画面の外は `paused`、「動きを減らす」は止まった 1 枚だけ描く `still`）は Host が決め、`EVT_SURFACE_STATE` で届く。SDK が canvas の大きさを合わせてから `onFrame` を呼ぶ。mod が面の canvas の `width`・`height`・`drawingBufferStorage` で上限を超える値を書いても、Worker の封鎖が上限に抑える（mod が自分で作った OffscreenCanvas には上限をかけない）。
- `open()` は、OffscreenCanvas を移せない（`UNSUPPORTED_FEATURE`）・権限が無い（`CAPABILITY_*`）とき以外の一時的な失敗（置く場所がまだ無い・タイムアウトなど）のあとに、もう一度呼べば開き直せる。
- `frame.pointer` は Host の入力（ビューポートの座標）を面の座標（CSS px）に直したもの。面がポインタを受けない層（ワールドの後ろ）でも読める。
- 権限 `surface:draw`（safe）を足した。`ubichill build` は `Ubi.surface` を使う Component にこの権限を付ける。
- Worker の封鎖で、WebGL の `WEBGL_debug_renderer_info`・`WEBGL_debug_shaders` を無いことにし、`UNMASKED_VENDOR_WEBGL`・`UNMASKED_RENDERER_WEBGL` は null、`VENDOR`・`RENDERER` は一般的な値を返すようにした（端末を見分けられる GPU の名前を mod に渡さない）。
