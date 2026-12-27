import type { RemixSource } from '@ubichill/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { worldEditTarget } from '@/lib/worlds/worldRef';
import { RemixDialog } from './RemixDialog';

interface Pending {
    source: RemixSource;
    finish: (path: string | null) => void;
}

/** ワールドの看板と外部の作品の編集で同じ選択肢を出す。移動を取りやめたら待っている側にも知らせる。 */
export function useRemixPicker(leaving: boolean) {
    const [pending, setPending] = useState<Pending | null>(null);
    const active = useRef<Pending | null>(null);
    useEffect(() => () => active.current?.finish(null), []);

    const choose = useCallback((source: RemixSource, signal?: AbortSignal): Promise<string | null> => {
        if (active.current || signal?.aborted) return Promise.resolve(null);
        return new Promise((resolve) => {
            const cancel = () => finish(null);
            const finish = (path: string | null) => {
                signal?.removeEventListener('abort', cancel);
                active.current = null;
                setPending(null);
                resolve(path);
            };
            signal?.addEventListener('abort', cancel, { once: true });
            active.current = { source, finish };
            setPending(active.current);
        });
    }, []);

    const edit = useCallback(
        (target: ReturnType<typeof worldEditTarget>, signal?: AbortSignal) =>
            target.copy ? choose(target.source, signal) : Promise.resolve(target.path),
        [choose],
    );

    return {
        edit,
        dialog: pending && <RemixDialog source={pending.source} leaving={leaving} onChoose={pending.finish} />,
    };
}
