import type { RequestHandler } from 'express';

export interface UploadSlotOptions {
    /** これを越える大きさ（Content-Length。書いていなければ大きい方）を、大きいものとして別に数える */
    largeAbove: number;
    /** backend 1 台で同時に受け取る数 */
    small: number;
    large: number;
    /** 1 人が同時に送れる数（全部と、そのうち大きいもの） */
    perUser: number;
    perUserLarge: number;
    /** 本文を受け取り終えるまでの時間: graceMs + 大きさ ÷ minBytesPerSecond。越えたら 408 で切る */
    minBytesPerSecond: number;
    graceMs: number;
    /** Content-Length を書いていないときに数える大きさ */
    maxBytes: number;
}

/**
 * 同時に受け取るアップロードの数を、本文を読む前に絞る（backend 1 台ごと）。大きいもの（動画）は別に数える。
 * 動画は 1 本 50 MB を読み込み、DB に書くときに何倍ものメモリを使うので、同時に何本も受けると backend がメモリの上限で落ちる。
 * 1 人がゆっくり送り続けて枠を埋めないよう、1 人の数にも上限を掛け、本文を受け取る時間を大きさに見合う長さで切る。
 * 空きが無ければ待たせずに断る（本文を読み込んで待たせると、待っている分だけメモリを使う）。requireAuth の後に置く。
 */
export function createUploadSlots(options: UploadSlotOptions): RequestHandler {
    const active = { small: 0, large: 0 };
    const byUser = new Map<string, { total: number; large: number }>();

    return (req, res, next) => {
        const userId = req.user?.id;
        if (!userId) {
            res.status(401).json({ error: 'Unauthorized' });
            return;
        }
        const declared = Number(req.get('content-length') ?? Number.NaN);
        const bytes = Number.isFinite(declared) ? declared : options.maxBytes;
        const lane = Number.isFinite(declared) && declared <= options.largeAbove ? 'small' : 'large';
        const mine = byUser.get(userId) ?? { total: 0, large: 0 };
        if (mine.total >= options.perUser || (lane === 'large' && mine.large >= options.perUserLarge)) {
            res.status(429)
                .set('Cache-Control', 'no-store')
                .json({ error: '前のアップロードが終わってから試してください', code: 'busy' });
            return;
        }
        if (active[lane] >= options[lane]) {
            res.status(503)
                .set({ 'Retry-After': '10', 'Cache-Control': 'no-store' })
                .json({ error: 'アップロードが混み合っています。少し待ってから試してください', code: 'busy' });
            return;
        }
        active[lane] += 1;
        mine.total += 1;
        if (lane === 'large') mine.large += 1;
        byUser.set(userId, mine);

        const deadline = setTimeout(
            () => {
                if (req.complete) return;
                if (!res.headersSent) {
                    res.status(408).set({ Connection: 'close', 'Cache-Control': 'no-store' }).json({
                        error: 'アップロードに時間がかかりすぎました。回線の速いところで試すか、小さくしてから試してください',
                        code: 'timeout',
                    });
                }
                // 残りを受け取らずに切る（応答を送り終えてから）
                res.once('finish', () => req.destroy());
            },
            options.graceMs + (bytes / options.minBytesPerSecond) * 1000,
        );
        deadline.unref();
        req.once('end', () => clearTimeout(deadline));
        // 送り終えたときも、途中で切られたときも 1 回だけ返す
        res.once('close', () => {
            clearTimeout(deadline);
            active[lane] -= 1;
            mine.total -= 1;
            if (lane === 'large') mine.large -= 1;
            if (mine.total === 0) byUser.delete(userId);
        });
        next();
    };
}
