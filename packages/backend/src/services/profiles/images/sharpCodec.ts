import sharp, { type OutputInfo, type Sharp, type WebpOptions } from 'sharp';
import type { ImageCodec, RenderTarget } from './imageCodec';
import {
    ANIMATED_LOSSLESS_TIMEOUT_SECONDS,
    LOSSLESS_TIMEOUT_SECONDS,
    LOSSLESS_WEBP,
    LOSSY_WEBP,
    mayTryLossless,
    prefersLossless,
    triesLossless,
} from './webpEncoding';

/** width・height は 1 コマの大きさ（動く画像の height は全部のコマを縦に並べた高さなので、pageHeight を使う） */
const rendered = ({ data, info }: { data: Buffer; info: OutputInfo }) => ({
    bytes: new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
    width: info.width,
    height: info.pageHeight ?? info.height,
    frames: info.pages ?? 1,
});

interface SharpCodecOptions {
    /** 展開してよい画素数の上限（ヘッダを偽った画像も展開の途中で止める） */
    maxPixels: number;
    /** 動く画像の全部のコマを合わせた画素数の上限（既定は maxPixels） */
    maxAnimationPixels?: number;
    /** 1 枚の処理にかけてよい秒数 */
    timeoutSeconds: number;
}

const resizeTo = (image: Sharp, target: RenderTarget): Sharp => {
    const resized = image.resize(
        target.width,
        target.height,
        target.fit === 'inside' ? { fit: 'inside', withoutEnlargement: true } : { fit: 'cover', position: 'centre' },
    );
    return target.background ? resized.flatten({ background: target.background }) : resized;
};

/** sharp（libvips）による実装。 */
export function createSharpCodec({ maxPixels, maxAnimationPixels, timeoutSeconds }: SharpCodecOptions): ImageCodec {
    // 長く動くサーバーで、処理した画像の中間結果をメモリに持ち続けない
    sharp.cache(false);

    /** コマごとに縮めた動く WebP。GIF は可逆も作って小さい方（可逆が 1.1 倍まで）を選ぶ（順に作り、同時に 2 本展開しない） */
    const renderAnimation = async (input: Uint8Array, target: RenderTarget, format: string | undefined) => {
        // 動く画像は EXIF の向きを持たない。全部のコマを縦に並べた 1 枚として回すと崩れるので autoOrient しない
        const frames = () =>
            resizeTo(
                sharp(input, { limitInputPixels: maxAnimationPixels ?? maxPixels, failOn: 'warning', pages: -1 }),
                target,
            );
        const lossy = await frames()
            .webp(LOSSY_WEBP)
            .timeout({ seconds: timeoutSeconds })
            .toBuffer({ resolveWithObject: true });
        const lossless =
            format === 'gif'
                ? await frames()
                      .webp(LOSSLESS_WEBP)
                      .timeout({ seconds: ANIMATED_LOSSLESS_TIMEOUT_SECONDS })
                      .toBuffer({ resolveWithObject: true })
                      .catch(() => null)
                : null;
        return rendered(
            lossless && prefersLossless(lossy.data.byteLength, lossless.data.byteLength) ? lossless : lossy,
        );
    };

    return {
        async probe(input) {
            try {
                // ヘッダだけを読むので画素数の上限はここでは掛けない（上限を超えたことを理由つきで返すため）
                const meta = await sharp(input, { limitInputPixels: false }).metadata();
                return meta.width && meta.height
                    ? { format: meta.format, width: meta.width, height: meta.height, frames: meta.pages ?? 1 }
                    : null;
            } catch {
                return null;
            }
        },
        async render(input, target) {
            const { format, hasAlpha, pages = 1 } = await sharp(input, { limitInputPixels: false }).metadata();
            if (target.animated && pages > 1 && target.format !== 'png') {
                return renderAnimation(input, target, format);
            }
            const resized = resizeTo(
                sharp(input, { limitInputPixels: maxPixels, failOn: 'warning', autoOrient: true, pages: 1 }),
                target,
            ).timeout({ seconds: timeoutSeconds });
            if (target.format === 'png') {
                return rendered(await resized.png({ compressionLevel: 9 }).toBuffer({ resolveWithObject: true }));
            }
            if (!mayTryLossless(format))
                return rendered(await resized.webp(LOSSY_WEBP).toBuffer({ resolveWithObject: true }));

            // 読み込みと縮小は 1 回だけ。縮めた画素（sRGB・RGBA）から非可逆と可逆を作る
            const decoded = await resized
                .toColourspace('srgb')
                .ensureAlpha()
                .raw({ depth: 'uchar' })
                .toBuffer({ resolveWithObject: true });
            const { width, height } = decoded.info;
            const encode = (options: WebpOptions, seconds: number) => {
                const pixels = sharp(decoded.data, { raw: { width, height, channels: 4 } });
                return (hasAlpha ? pixels : pixels.removeAlpha())
                    .webp(options)
                    .timeout({ seconds })
                    .toBuffer({ resolveWithObject: true });
            };
            const [lossy, lossless] = await Promise.all([
                encode(LOSSY_WEBP, timeoutSeconds),
                // 可逆が失敗・時間切れでも、アップロードは非可逆で通す
                triesLossless(format, decoded.data)
                    ? Promise.resolve()
                          .then(() => encode(LOSSLESS_WEBP, LOSSLESS_TIMEOUT_SECONDS))
                          .catch(() => null)
                    : null,
            ]);
            return rendered(
                lossless && prefersLossless(lossy.data.byteLength, lossless.data.byteLength) ? lossless : lossy,
            );
        },
    };
}
