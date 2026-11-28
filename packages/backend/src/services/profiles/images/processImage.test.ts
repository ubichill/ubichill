import { randomBytes } from 'node:crypto';
import { crc32 } from 'node:zlib';
import { PROFILE_IMAGE_MAX_PIXELS, PROFILE_IMAGE_SIZES } from '@ubichill/shared';
import sharp from 'sharp';
import { describe, expect, it, vi } from 'vitest';
import type { ImageCodec } from './imageCodec';
import { imageHashOf, processImage, processProfileImage } from './processImage';
import { createSharpCodec } from './sharpCodec';

const codec = createSharpCodec({ maxPixels: PROFILE_IMAGE_MAX_PIXELS, timeoutSeconds: 10 });

/** 上半分が赤・下半分が青の画像（保存されたままの向き）。 */
async function halfRedHalfBlue(width: number, height: number): Promise<Buffer> {
    const raw = Buffer.alloc(width * height * 3);
    for (const i of Array.from({ length: width * height }, (_, n) => n)) {
        raw[i * 3 + (Math.floor(i / width) < height / 2 ? 0 : 2)] = 255;
    }
    return sharp(raw, { raw: { width, height, channels: 3 } })
        .png()
        .toBuffer();
}

const solid = (color: string, width = 40, height = 40) =>
    sharp({ create: { width, height, channels: 3, background: color } })
        .png()
        .toBuffer();

async function pixelAt(webp: Uint8Array, x: number, y: number): Promise<{ r: number; g: number; b: number }> {
    const { data, info } = await sharp(webp).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const i = (y * info.width + x) * 3;
    return { r: data[i], g: data[i + 1], b: data[i + 2] };
}

const processed = async (input: Uint8Array, kind: 'avatar' | 'banner' = 'avatar') => {
    const result = await processProfileImage(input, kind, codec);
    if (!result.ok) throw new Error(`作り直せなかった: ${result.code}`);
    return result.image;
};

describe('processProfileImage（sharp で作り直す）', () => {
    it('決まった大きさの WebP にする（アイコンは正方形・バナーは 3:1、cover で切り抜く）', async () => {
        const input = await solid('#336699', 800, 300);
        const avatar = await processed(input, 'avatar');
        const banner = await processed(input, 'banner');
        expect(avatar.contentType).toBe('image/webp');
        expect(await sharp(avatar.bytes).metadata()).toMatchObject({ format: 'webp', ...PROFILE_IMAGE_SIZES.avatar });
        expect(await sharp(banner.bytes).metadata()).toMatchObject({ format: 'webp', ...PROFILE_IMAGE_SIZES.banner });
        expect({ width: banner.width, height: banner.height }).toEqual(PROFILE_IMAGE_SIZES.banner);
    });

    it('EXIF の向きを反映してから、EXIF（著作者・位置などを含む）を消す', async () => {
        // 横長に保存し、向き 6（時計回りに 90°）で縦長に見せる。上の赤は右、下の青は左に来る
        const stored = await sharp(await halfRedHalfBlue(60, 20))
            .jpeg()
            .withExif({ IFD0: { Artist: 'secret-artist', Copyright: 'secret' } })
            .withMetadata({ orientation: 6 })
            .toBuffer();
        expect((await sharp(stored).metadata()).orientation).toBe(6);

        const avatar = await processed(stored);
        const meta = await sharp(avatar.bytes).metadata();
        expect(meta.orientation).toBeUndefined();
        expect(meta.exif).toBeUndefined();
        expect(meta.icc).toBeUndefined();
        expect(meta.xmp).toBeUndefined();
        expect(Buffer.from(avatar.bytes).includes('secret-artist')).toBe(false);
        const left = await pixelAt(avatar.bytes, 60, 256);
        const right = await pixelAt(avatar.bytes, 450, 256);
        expect(left.b).toBeGreaterThan(200);
        expect(left.r).toBeLessThan(60);
        expect(right.r).toBeGreaterThan(200);
        expect(right.b).toBeLessThan(60);
    });

    it('動く画像（GIF・WebP）は最初のコマだけの静止画にする', async () => {
        const frames = [await solid('#ff0000'), await solid('#0000ff')];
        for (const animated of [
            await sharp(frames, { join: { animated: true } })
                .gif()
                .toBuffer(),
            await sharp(frames, { join: { animated: true } })
                .webp()
                .toBuffer(),
        ]) {
            expect((await sharp(animated).metadata()).pages).toBe(2);
            const avatar = await processed(animated);
            const meta = await sharp(avatar.bytes).metadata();
            expect(meta.pages ?? 1).toBe(1);
            expect(meta.height).toBe(PROFILE_IMAGE_SIZES.avatar.height);
            const center = await pixelAt(avatar.bytes, 256, 256);
            expect(center.r).toBeGreaterThan(200);
            expect(center.b).toBeLessThan(60);
        }
    });

    it('同じ内容なら同じハッシュ、違えば違うハッシュ（URL に入れて置き換えを見分ける）', async () => {
        const a = await processed(await solid('#112233'));
        const b = await processed(await solid('#112233'));
        const c = await processed(await solid('#332211'));
        expect(a.hash).toBe(b.hash);
        expect(a.hash).not.toBe(c.hash);
        expect(a.hash).toBe(imageHashOf(a.bytes));
        expect(a.hash).toMatch(/^[A-Za-z0-9_-]{43}$/);
    });

    it('画像でないもの・SVG・壊れた画像は断る', async () => {
        const svg = Buffer.from(
            '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><image href="https://evil.example/x.png"/></svg>',
        );
        const jpeg = await sharp(await solid('#808080', 200, 200))
            .jpeg()
            .toBuffer();
        expect(await processProfileImage(Buffer.from('hello, not an image'), 'avatar', codec)).toMatchObject({
            ok: false,
            code: 'undecodable',
        });
        expect(
            await processProfileImage(Buffer.from('<html><script>alert(1)</script>'), 'avatar', codec),
        ).toMatchObject({
            ok: false,
        });
        expect(await processProfileImage(svg, 'avatar', codec)).toMatchObject({ ok: false, code: 'unsupported' });
        expect(await processProfileImage(jpeg.subarray(0, jpeg.length - 200), 'avatar', codec)).toMatchObject({
            ok: false,
            code: 'undecodable',
        });
    });

    it('小さなファイルで巨大な画素数を名乗る画像（展開爆弾）は、展開する前に断る', async () => {
        const png = Buffer.from(await solid('#000000', 1, 1));
        // IHDR の幅・高さを 100000 × 100000 に書き換え、CRC を合わせる
        png.writeUInt32BE(100_000, 16);
        png.writeUInt32BE(100_000, 20);
        png.writeUInt32BE(crc32(png.subarray(12, 29)), 29);
        expect(png.byteLength).toBeLessThan(200);
        expect(await processProfileImage(png, 'avatar', codec)).toMatchObject({ ok: false, code: 'too-many-pixels' });
    });

    it('ヘッダの確認をすり抜けても、展開の途中で画素数の上限で止める', async () => {
        const strict = createSharpCodec({ maxPixels: 100, timeoutSeconds: 10 });
        await expect(strict.render(await solid('#000000', 20, 20), PROFILE_IMAGE_SIZES.avatar)).rejects.toThrow();
    });
});

describe('processProfileImage（判定の手順）', () => {
    const fakeCodec = (overrides: Partial<ImageCodec> = {}): ImageCodec => ({
        probe: vi.fn(async () => ({ format: 'png', width: 10, height: 10, frames: 1 })),
        render: vi.fn(async () => ({ bytes: new Uint8Array([1, 2, 3]), width: 512, height: 512, frames: 1 })),
        ...overrides,
    });

    it('空・大きすぎる入力は、読み込みを始める前に断る', async () => {
        const fake = fakeCodec();
        expect(await processProfileImage(new Uint8Array(), 'avatar', fake)).toMatchObject({ ok: false, code: 'empty' });
        expect(
            await processProfileImage(new Uint8Array(11), 'avatar', fake, { maxBytes: 10, maxPixels: 100 }),
        ).toMatchObject({ ok: false, code: 'too-large' });
        expect(fake.probe).not.toHaveBeenCalled();
    });

    it('上限ちょうどは通す', async () => {
        const fake = fakeCodec();
        expect(
            await processProfileImage(new Uint8Array(10), 'avatar', fake, { maxBytes: 10, maxPixels: 100 }),
        ).toMatchObject({ ok: true });
    });

    it('受け付けない形式・画素数の多すぎる画像は、作り直す前に断る', async () => {
        for (const format of ['svg', 'tiff', 'pdf', 'raw', 'magick']) {
            const fake = fakeCodec({ probe: async () => ({ format, width: 10, height: 10, frames: 1 }) });
            expect(await processProfileImage(new Uint8Array(4), 'avatar', fake)).toMatchObject({ code: 'unsupported' });
            expect(fake.render).not.toHaveBeenCalled();
        }
        const huge = fakeCodec({ probe: async () => ({ format: 'jpeg', width: 10_001, height: 10_000, frames: 1 }) });
        expect(
            await processProfileImage(new Uint8Array(4), 'avatar', huge, { maxBytes: 10, maxPixels: 100_000_000 }),
        ).toMatchObject({ code: 'too-many-pixels' });
        expect(huge.render).not.toHaveBeenCalled();
    });

    describe('圧縮の選び方（ワールドの画像と同じ codec）', () => {
        const worldCodec = createSharpCodec({ maxPixels: PROFILE_IMAGE_MAX_PIXELS, timeoutSeconds: 10 });
        const rawOf = async (bytes: Uint8Array | Buffer) =>
            (await sharp(bytes).removeAlpha().raw().toBuffer()).toString('base64');
        const render = (input: Buffer) =>
            worldCodec.render(new Uint8Array(input), { width: 2048, height: 2048, fit: 'inside' });

        const pixelArt = async (cells: number, scale: number, pattern: (x: number, y: number) => boolean) => {
            const raw = Buffer.alloc(cells * cells * 3);
            for (const i of Array.from({ length: cells * cells }, (_, n) => n)) {
                raw.set(pattern(i % cells, Math.floor(i / cells)) ? [217, 87, 99] : [34, 32, 52], i * 3);
            }
            return sharp(raw, { raw: { width: cells, height: cells, channels: 3 } })
                .resize(cells * scale, cells * scale, { kernel: 'nearest' })
                .png()
                .toBuffer();
        };
        const webpCalls = async (task: () => Promise<unknown>) => {
            const spy = vi.spyOn(sharp.prototype, 'webp');
            await task();
            const calls = spy.mock.calls.map(([options]) => options);
            spy.mockRestore();
            return calls;
        };

        it('ドット絵の PNG は可逆にする（画素がそのまま残り、非可逆より小さい）', async () => {
            const png = await pixelArt(32, 8, (x, y) => (Math.floor(x / 4) + Math.floor(y / 4)) % 2 === 0);
            const lossy = await sharp(png).webp({ quality: 82 }).toBuffer();
            const rendered = await render(png);
            expect(await rawOf(rendered.bytes)).toBe(await rawOf(png));
            expect(rendered.bytes.byteLength).toBeLessThan(lossy.byteLength);
        });

        it('細かいドット絵を大きく引き伸ばしたもの（64 マスを 1024px）も可逆にする', async () => {
            const png = await pixelArt(64, 16, (x, y) => (x * 7 + y * 3) % 5 < 2);
            const rendered = await render(png);
            expect(await rawOf(rendered.bytes)).toBe(await rawOf(png));
        });

        it('元の大きさの細かいドット絵も可逆にする', async () => {
            const png = await pixelArt(32, 1, (x, y) => (x + y) % 3 === 0);
            expect(await rawOf((await render(png)).bytes)).toBe(await rawOf(png));
        });

        it('色の多い PNG（写真・スクリーンショット・わずかなノイズ）は、可逆を作らずに非可逆にする', async () => {
            // なだらかなグラデーションに ±1 のノイズ（非可逆ならとても小さくなるが、可逆は大きい）
            const noise = Buffer.from(
                randomBytes(512 * 512 * 3).map((b, n) => 8 + Math.floor(n / 3 / 1100) + (b % 3) - 1),
            );
            const png = await sharp(noise, { raw: { width: 512, height: 512, channels: 3 } })
                .png()
                .toBuffer();
            const rendered: Array<Uint8Array<ArrayBufferLike>> = [];
            expect(
                await webpCalls(async () => {
                    rendered.push((await render(png)).bytes);
                }),
            ).toEqual([{ quality: 82 }]);
            expect(await rawOf(rendered[0] ?? new Uint8Array())).not.toBe(await rawOf(png));
        });

        it('可逆が失敗しても、非可逆でアップロードを通す', async () => {
            const png = await pixelArt(32, 1, (x, y) => (x + y) % 3 === 0);
            const original = sharp.prototype.webp;
            const failLossless = function (this: sharp.Sharp, options?: sharp.WebpOptions) {
                if (options?.lossless) throw new Error('lossless failed');
                return original.call(this, options);
            };
            const spy = vi.spyOn(sharp.prototype, 'webp').mockImplementation(failLossless as typeof original);
            const rendered = await render(png);
            spy.mockRestore();
            expect(await sharp(rendered.bytes).metadata()).toMatchObject({ format: 'webp', width: 32, height: 32 });
            expect(await rawOf(rendered.bytes)).not.toBe(await rawOf(png));
        });

        it('透明な部分は残し、透明でない画像に透明度を足さない', async () => {
            const transparent = await sharp({
                create: { width: 64, height: 64, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
            })
                .png()
                .toBuffer();
            expect((await sharp((await render(transparent)).bytes).metadata()).hasAlpha).toBe(true);
            const opaque = await sharp(await solid('#336699', 64, 64))
                .jpeg()
                .toBuffer();
            expect((await sharp((await render(opaque)).bytes).metadata()).hasAlpha).toBe(false);
        });

        it('JPEG は可逆を試さない（作り直しは 1 回）', async () => {
            const jpeg = await sharp(await solid('#336699', 64, 64))
                .jpeg()
                .toBuffer();
            expect(await webpCalls(() => render(jpeg))).toEqual([{ quality: 82 }]);
        });
    });

    it('作り直しに失敗したら（壊れた画像・時間切れ）理由つきで断る', async () => {
        const fake = fakeCodec({ render: async () => Promise.reject(new Error('VipsJpeg: premature end')) });
        expect(await processProfileImage(new Uint8Array(4), 'banner', fake)).toMatchObject({
            ok: false,
            code: 'undecodable',
        });
    });

    it('種類ごとの大きさで作り直させる', async () => {
        const fake = fakeCodec();
        await processProfileImage(new Uint8Array(4), 'banner', fake);
        expect(fake.render).toHaveBeenCalledWith(expect.any(Uint8Array), PROFILE_IMAGE_SIZES.banner);
    });
});

describe('processImage（動く画像のコマを保つ）', () => {
    const ANIMATION = { maxFrames: 300, maxPixels: 60_000_000 };
    const LIMITS = { maxBytes: 10 * 1024 * 1024, maxPixels: 40_000_000, animation: ANIMATION };
    const worldCodec = createSharpCodec({ maxPixels: 40_000_000, maxAnimationPixels: 60_000_000, timeoutSeconds: 20 });
    const animatedOf = async (colors: string[], format: 'gif' | 'webp', width = 300, height = 200) => {
        const frames = await Promise.all(colors.map((color) => solid(color, width, height)));
        const joined = sharp(frames, { join: { animated: true } });
        const delay = colors.map((_, n) => 100 * (n + 1));
        return format === 'gif'
            ? joined.gif({ delay, loop: 3 }).toBuffer()
            : joined.webp({ delay, loop: 3 }).toBuffer();
    };
    /** n コマ目の真ん中の色 */
    const frameColor = async (webp: Uint8Array, n: number) => {
        const meta = await sharp(webp).metadata();
        const { data, info } = await sharp(webp, { pages: -1 })
            .removeAlpha()
            .raw()
            .toBuffer({ resolveWithObject: true });
        const pageHeight = meta.height ?? 0;
        const i = ((n * pageHeight + Math.floor(pageHeight / 2)) * info.width + Math.floor(info.width / 2)) * 3;
        return { r: data[i], g: data[i + 1], b: data[i + 2] };
    };

    it.each(['gif', 'webp'] as const)(
        '動く %s をコマごとに縮めた動く WebP にし、コマの長さと繰り返しの数を保つ',
        async (format) => {
            const input = await animatedOf(['#ff0000', '#00ff00', '#0000ff'], format);
            const result = await processImage(input, { width: 150, height: 150, fit: 'inside' }, worldCodec, LIMITS);
            if (!result.ok) throw new Error(result.message);
            // width・height は 1 コマの大きさ（全部のコマを縦に並べた高さではない）
            expect(result.image).toMatchObject({ contentType: 'image/webp', width: 150, height: 100, animated: true });
            const meta = await sharp(result.image.bytes).metadata();
            expect(meta).toMatchObject({ format: 'webp', pages: 3, width: 150, height: 100, loop: 3 });
            expect(meta.delay).toEqual([100, 200, 300]);
            expect((await frameColor(result.image.bytes, 0)).r).toBeGreaterThan(200);
            expect((await frameColor(result.image.bytes, 1)).g).toBeGreaterThan(200);
            expect((await frameColor(result.image.bytes, 2)).b).toBeGreaterThan(200);
        },
    );

    it('色の少ない動く GIF（ドット絵）は可逆にして、どのコマの画素もそのまま残す', async () => {
        const input = await animatedOf(['#d95763', '#222034'], 'gif', 48, 32);
        const result = await processImage(input, { width: 2048, height: 2048, fit: 'inside' }, worldCodec, LIMITS);
        if (!result.ok) throw new Error(result.message);
        const raw = async (bytes: Uint8Array | Buffer) =>
            (await sharp(bytes, { pages: -1 }).removeAlpha().raw().toBuffer()).toString('base64');
        expect(await raw(result.image.bytes)).toBe(await raw(input));
    });

    it('コマが 1 つの画像・PNG で書く指定は、止まった画像として作り直す', async () => {
        const still = await processImage(
            await solid('#123456'),
            { width: 64, height: 64, fit: 'inside' },
            worldCodec,
            LIMITS,
        );
        expect(still).toMatchObject({ ok: true, image: { animated: false } });
        const png = await processImage(
            await animatedOf(['#ff0000', '#0000ff'], 'gif'),
            { width: 64, height: 64, fit: 'inside', format: 'png' },
            worldCodec,
            LIMITS,
        );
        expect(png).toMatchObject({ ok: true, image: { contentType: 'image/png', animated: false } });
    });

    it('ヘッダの確認をすり抜けても、全部のコマの画素数の上限で展開を止める', async () => {
        const strict = createSharpCodec({
            maxPixels: 40_000_000,
            maxAnimationPixels: 300 * 200 * 2,
            timeoutSeconds: 10,
        });
        await expect(
            strict.render(await animatedOf(['#ff0000', '#00ff00', '#0000ff'], 'gif'), {
                width: 100,
                height: 100,
                fit: 'inside',
                animated: true,
            }),
        ).rejects.toThrow();
    });

    describe('判定の手順', () => {
        const animatedProbe = (frames: number, width = 100, height = 100) =>
            fakeAnimatedCodec({ format: 'gif', width, height, frames });
        function fakeAnimatedCodec(probe: { format: string; width: number; height: number; frames: number }) {
            return {
                probe: vi.fn(async () => probe),
                render: vi.fn(async (_input: Uint8Array, target: { animated?: boolean }) => ({
                    bytes: new Uint8Array([1]),
                    width: 10,
                    height: 10,
                    frames: target.animated ? probe.frames : 1,
                })),
            };
        }
        const target = { width: 2048, height: 2048, fit: 'inside' as const };
        const limits = { maxBytes: 100, maxPixels: 1_000, animation: { maxFrames: 300, maxPixels: 3_000_000 } };

        it('コマ数は上限ちょうどまで通し、越えたら作り直す前に断る', async () => {
            const atLimit = animatedProbe(300);
            expect(await processImage(new Uint8Array(4), target, atLimit, limits)).toMatchObject({
                ok: true,
                image: { animated: true },
            });
            expect(atLimit.render).toHaveBeenCalledWith(expect.any(Uint8Array), { ...target, animated: true });
            const over = animatedProbe(301);
            expect(await processImage(new Uint8Array(4), target, over, limits)).toMatchObject({
                ok: false,
                code: 'too-many-frames',
            });
            expect(over.render).not.toHaveBeenCalled();
        });

        it('全部のコマの画素数で数える（1 コマが小さくてもコマが多ければ断る。ちょうどは通す）', async () => {
            expect(await processImage(new Uint8Array(4), target, animatedProbe(300, 100, 100), limits)).toMatchObject({
                ok: true,
            });
            const over = animatedProbe(300, 101, 100);
            expect(await processImage(new Uint8Array(4), target, over, limits)).toMatchObject({
                ok: false,
                code: 'too-many-pixels',
            });
            expect(over.render).not.toHaveBeenCalled();
        });

        it('animation を渡さなければ（プロフィール画像）、コマ数は見ずに最初のコマだけで作り直す', async () => {
            const codec = animatedProbe(5000, 10, 10);
            const { animation: _, ...still } = limits;
            expect(await processImage(new Uint8Array(4), target, codec, still)).toMatchObject({
                ok: true,
                image: { animated: false },
            });
            expect(codec.render).toHaveBeenCalledWith(expect.any(Uint8Array), target);
        });
    });
});
