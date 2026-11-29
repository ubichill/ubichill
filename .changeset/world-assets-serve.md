---
"@ubichill/backend": minor
"@ubichill/db": patch
---

ワールドに含めた素材を `/api/v1/authors/<handle>/worlds/<名前>.assets/<パス>` で配る。リポジトリのワールドはファイルのハッシュを定義の `spec.assets` と照らしてから配り（SVG は CSP の sandbox 付き）、DB のワールドはドライブの素材（`/api/v1/assets/<hash>.<拡張子>`）へ 302 で回す（残っている版の素材はワールドごとに少しの間覚え、でたらめなパスのたびに DB を引かない）。`?v=` が今配る中身の印でなければ 404（no-store）にし、古い中身を新しい URL で CDN に cache させない。DB に置くワールドは、ドライブの素材でない `spec.assets` を断る。
