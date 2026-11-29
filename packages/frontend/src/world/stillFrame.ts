import { useEffect, useState } from 'react';
import { loopFadeCanvasSize } from './backgroundVideoLoop';

/** 止めたコマを写す絵の長い辺（大きな外の画像をそのまま写さない） */
export const STILL_FRAME_MAX_EDGE = 4096;

/** 動かない形式（SVG・JPEG）。ほかの形式（GIF・WebP・PNG・AVIF・拡張子の無いもの）は動くかもしれない */
const STILL_EXTENSIONS = new Set(['svg', 'jpg', 'jpeg']);

/** 動く画像かもしれないか（止めたコマを作る価値があるか）。URL のパスの拡張子で決める */
export function mayAnimate(src: string): boolean {
    if (!URL.canParse(src)) return false;
    const path = new URL(src).pathname;
    const dot = path.lastIndexOf('.');
    const extension = dot < 0 || dot < path.lastIndexOf('/') ? '' : path.slice(dot + 1).toLowerCase();
    return !STILL_EXTENSIONS.has(extension);
}

/**
 * 動く画像（GIF・動く WebP など）の最初のコマを写した、止めた絵の URL（blob:）。動きを減らすときに使う。
 * active でない・動かない形式・読めない（CORS を許さないサーバー）ときは null（元の画像をそのまま出す）。
 */
export function useStillFrame(src: string | undefined, active: boolean): string | null {
    const [frame, setFrame] = useState<{ src: string; url: string } | null>(null);
    useEffect(() => {
        if (!active || !src || !mayAnimate(src)) return;
        const state = { cancelled: false, url: null as string | null };
        const image = new Image();
        // 写した canvas から絵を取り出すので、CORS で読める画像だけ（読めなければ onerror で何もしない）
        image.crossOrigin = 'anonymous';
        image.decoding = 'async';
        image.onload = () => {
            const size = loopFadeCanvasSize(
                { width: image.naturalWidth, height: image.naturalHeight },
                STILL_FRAME_MAX_EDGE,
            );
            const canvas = document.createElement('canvas');
            const context = size ? canvas.getContext('2d') : null;
            if (state.cancelled || !size || !context) return;
            canvas.width = size.width;
            canvas.height = size.height;
            context.drawImage(image, 0, 0, size.width, size.height);
            canvas.toBlob((blob) => {
                if (!blob || state.cancelled) return;
                state.url = URL.createObjectURL(blob);
                setFrame({ src, url: state.url });
            });
        };
        image.src = src;
        return () => {
            state.cancelled = true;
            image.onload = null;
            if (!state.url) return;
            URL.revokeObjectURL(state.url);
            // 消した URL を、同じ画像でもう一度読むまでの間に出さない
            setFrame((current) => (current?.url === state.url ? null : current));
        };
    }, [src, active]);
    return active && src !== undefined && frame?.src === src ? frame.url : null;
}
