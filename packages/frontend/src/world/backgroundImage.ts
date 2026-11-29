import type { WorldEnvironmentData } from '@ubichill/shared';

/**
 * 背景の画像を CSS の値にする。http(s) の URL だけを通し、URL として正規化してから引用符で囲む
 * （引用符・改行は URL の正規化で符号化・除去されるので、CSS の値を抜け出せない）。
 */
export function backgroundImageStyle(
    environment: Pick<WorldEnvironmentData, 'backgroundImage' | 'backgroundImageFit'>,
    /** 動きを減らすときに見せる止めたコマ（このページが作った blob: の URL）。ほかの値は使わない */
    stillFrame?: string | null,
): { backgroundImage: string; backgroundSize?: string; backgroundRepeat: string; backgroundPosition: string } | null {
    const source = environment.backgroundImage;
    if (!source || !URL.canParse(source)) return null;
    const written = new URL(source);
    if (written.protocol !== 'https:' && written.protocol !== 'http:') return null;
    // blob: の後ろに作ったページの origin が付いたものだけ（URL.createObjectURL の形）
    const url =
        stillFrame && /^blob:https?:\/\/[^/]/.test(stillFrame) && URL.canParse(stillFrame)
            ? new URL(stillFrame)
            : written;
    return environment.backgroundImageFit === 'tile'
        ? { backgroundImage: `url("${url.href}")`, backgroundRepeat: 'repeat', backgroundPosition: '0 0' }
        : {
              backgroundImage: `url("${url.href}")`,
              backgroundSize: 'cover',
              backgroundRepeat: 'no-repeat',
              backgroundPosition: 'center',
          };
}
