import type { RequestHandler } from 'express';

/**
 * 同時に受け取るアップロードの数を、本文を読む前に絞る（backend 1 台ごと）。大きいもの（Content-Length が largeAbove を越える・
 * 書いていない）は別に数える。動画は 1 本 50 MB を読み込み、DB に書くときに何倍ものメモリを使うので、同時に何本も受けると
 * backend がメモリの上限で落ちる。空きが無ければ待たせずに 503（本文を読み込んで待たせると、待っている分だけメモリを使う）。
 */
export function createUploadSlots(options: { largeAbove: number; small: number; large: number }): RequestHandler {
    const active = { small: 0, large: 0 };
    return (req, res, next) => {
        const length = Number(req.get('content-length') ?? Number.NaN);
        const lane = Number.isFinite(length) && length <= options.largeAbove ? 'small' : 'large';
        if (active[lane] >= options[lane]) {
            res.status(503)
                .set({ 'Retry-After': '10', 'Cache-Control': 'no-store' })
                .json({ error: 'アップロードが混み合っています。少し待ってから試してください', code: 'busy' });
            return;
        }
        active[lane] += 1;
        // 送り終えたときも、途中で切られたときも 1 回だけ返す
        res.once('close', () => {
            active[lane] -= 1;
        });
        next();
    };
}
