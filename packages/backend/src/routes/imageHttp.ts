/** 画像・動画を受け取る・配る route の共通の形（プロフィール画像・ワールドの素材・サーバーのアイコン）。 */
import express, { type ErrorRequestHandler, type RequestHandler, type Response } from 'express';

/** 内容のハッシュ入りの URL なので、同じ URL の中身は変わらない */
const IMMUTABLE = 'public, max-age=31536000, immutable';
/** 画像の URL を直接開かれても、文書として何も実行させない */
const IMAGE_CSP = "default-src 'none'; style-src 'unsafe-inline'; sandbox";
/**
 * 動画の URL を直接開いたときは、ブラウザが自分で作る再生の画面が同じ URL を読む（media-src）。sandbox で origin が null に
 * なるのでその読み込みは別のオリジン扱いになり、route の付ける Access-Control-Allow-Origin: * で通る。
 */
const VIDEO_CSP = "default-src 'none'; media-src 'self'; style-src 'unsafe-inline'; sandbox";
const MB = 1024 * 1024;

/** 本文（image/* のバイト列）を Buffer で受け取る */
export const readImageBody = (maxBytes: number): RequestHandler => express.raw({ type: 'image/*', limit: maxBytes });

/**
 * 本文（画像か動画のバイト列）を Buffer で受け取る。Content-Type は受け取るかどうかにだけ使い、形式は中身で決める
 * （拡張子から決める OS・ブラウザがあり、信じない）。
 */
export const readMediaBody = (maxBytes: number): RequestHandler =>
    express.raw({ type: ['image/*', 'video/*', 'application/octet-stream'], limit: maxBytes });

/** 本文を受け取れなかったとき（大きすぎる・壊れている）の応答。router の最後に置く */
export const imageBodyErrors =
    (maxBytes: number, tooLarge = `画像は ${maxBytes / MB} MB までです`): ErrorRequestHandler =>
    (err: unknown, _req, res, next) => {
        // 本文を受け取る時間を越えて先に応答した（uploadSlots の 408）後に、切った本文の読み込みが失敗で終わったとき
        if (res.headersSent) return;
        const type = typeof err === 'object' && err !== null && 'type' in err ? err.type : undefined;
        if (type === 'entity.too.large') {
            res.status(413).json({ error: tooLarge, code: 'too-large' });
            return;
        }
        if (typeof type === 'string') {
            res.status(400).json({ error: '画像を受け取れませんでした', code: 'invalid' });
            return;
        }
        next(err);
    };

/** 見つからない画像。同じ内容をまた上げれば同じ URL が有効に戻るので、cache させない */
export const sendImageNotFound = (res: Response): void => {
    res.status(404).set('Cache-Control', 'no-store').json({ error: 'Not found' });
};

/**
 * 画像・動画を配るときの安全の頭。URL を直接開かれても何も実行させない（SVG のスクリプトも）。
 * ほかのオリジン（開発時のフロント・連合先のサーバー）の <img>・<video> からは読めるようにする（helmet の既定は same-origin）。
 */
export function mediaSafetyHeaders(contentType: string): Record<string, string> {
    return {
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': contentType.startsWith('video/') ? VIDEO_CSP : IMAGE_CSP,
        'Cross-Origin-Resource-Policy': 'cross-origin',
    };
}

/** ハッシュ入りの URL の画像・動画の頭（長く cache させる） */
export function setMediaHeaders(res: Response, hash: string, contentType: string): void {
    res.set({
        'Content-Type': contentType,
        'Cache-Control': IMMUTABLE,
        ETag: `"${hash}"`,
        ...mediaSafetyHeaders(contentType),
    });
}

/** ハッシュ入りの URL の画像を配る（長く cache させる） */
export function sendImage(res: Response, image: { hash: string; bytes: Uint8Array }, contentType: string): void {
    setMediaHeaders(res, image.hash, contentType);
    res.send(Buffer.from(image.bytes.buffer, image.bytes.byteOffset, image.bytes.byteLength));
}
