import { useEffect, useRef } from 'react';
import { socialButton } from '@/components/social/buttons';

/**
 * 続きを読む。auto の間は見えるところまでスクロールしたら自動で読み、押せばいつでも読む（失敗の後もこれで読み直す）。
 * auto を決めるのは lib/account/storage.ts の autoLoads（失敗したら止める）。
 */
export function MoreButton({ loading, auto, onMore }: { loading: boolean; auto: boolean; onMore: () => void }) {
    const ref = useRef<HTMLButtonElement>(null);
    const latest = useRef(onMore);
    latest.current = onMore;
    useEffect(() => {
        const target = ref.current;
        if (!target || !auto || typeof IntersectionObserver === 'undefined') return;
        const observer = new IntersectionObserver((entries) => {
            if (entries.some((entry) => entry.isIntersecting)) {
                observer.disconnect();
                latest.current();
            }
        });
        observer.observe(target);
        return () => observer.disconnect();
    }, [auto]);
    return (
        <button
            ref={ref}
            type="button"
            className={socialButton({ tone: 'secondary' })}
            disabled={loading}
            onClick={onMore}
        >
            {loading ? '読み込み中...' : 'もっと見る'}
        </button>
    );
}
