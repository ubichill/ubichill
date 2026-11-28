-- 今ある行はどれも作り直した止まった WebP。足した後は既定値を外す（入れる側が必ず決める）
ALTER TABLE "world_assets" ADD COLUMN "content_type" text DEFAULT 'image/webp' NOT NULL;--> statement-breakpoint
ALTER TABLE "world_assets" ALTER COLUMN "content_type" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "world_assets" ADD COLUMN "animated" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- 圧縮しない保存にして、substring で要る範囲の TOAST だけを読む（動画の Range）。WebP・MP4・WebM はもう圧縮してあり、
-- pglz はほとんど縮まない。今ある行はそのまま（新しく入れる行から効く）
ALTER TABLE "world_assets" ALTER COLUMN "bytes" SET STORAGE EXTERNAL;
