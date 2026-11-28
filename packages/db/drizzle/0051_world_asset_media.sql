-- 今ある行はどれも作り直した止まった WebP。既定値はローリング更新の間に古い pod が列を書かずに足すために残す（次の版で外す）
ALTER TABLE "world_assets" ADD COLUMN "content_type" text DEFAULT 'image/webp' NOT NULL;--> statement-breakpoint
ALTER TABLE "world_assets" ADD COLUMN "animated" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- 圧縮しない保存にして、substring で要る範囲の TOAST だけを読む（動画の Range）。WebP・MP4・WebM はもう圧縮してあり、
-- pglz はほとんど縮まない。今ある行はそのまま（新しく入れる行から効く）
ALTER TABLE "world_assets" ALTER COLUMN "bytes" SET STORAGE EXTERNAL;
