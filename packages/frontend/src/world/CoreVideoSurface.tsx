import { readCoreData, VideoDataSchema } from '@ubichill/core-components';
import { mediaOutput } from '@ubichill/react';
import type { ComponentInstance } from '@ubichill/shared';
import type React from 'react';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useReducedMotion } from '@/lib/settings/motionSetting';
import { css, cva } from '@/styled-system/css';
import { useEditorPreview } from './editorPreview';
import { surfacePlacement } from './surfacePlacement';
import { videoShouldPlay, videoSound } from './videoPlayback';

/** 見る人がページを一度でも操作したか（音のある再生をブラウザが許すか）。操作したら true のまま */
function useUserActivated(): boolean {
    const [activated, setActivated] = useState(() => navigator.userActivation?.hasBeenActive ?? false);
    useEffect(() => {
        if (activated) return;
        const done = () => setActivated(true);
        window.addEventListener('pointerdown', done, { once: true });
        window.addEventListener('keydown', done, { once: true });
        return () => {
            window.removeEventListener('pointerdown', done);
            window.removeEventListener('keydown', done);
        };
    }, [activated]);
    return activated;
}

/**
 * `core:video` の面。作者が置いた動画のファイルを、見る人ごとに流す（部屋の全員で位置をそろえない）。
 * 押せない（下のものの操作を邪魔しない）。動画がまだ無ければ枠だけ出す（置き忘れに気づけるように）。
 */
export const CoreVideoSurface: React.FC<{ entity: ComponentInstance }> = ({ entity }) => {
    const parsed = readCoreData(VideoDataSchema, entity.data ?? {});
    const data = parsed.success ? parsed.data : null;
    const editing = useEditorPreview();
    const reduced = useReducedMotion();
    const level = useSyncExternalStore(mediaOutput.subscribe, mediaOutput.get);
    const activated = useUserActivated();
    const ref = useRef<HTMLVideoElement>(null);
    const src = data?.src ?? '';
    const sound = videoSound(data?.sound ?? false, activated, level);

    // biome-ignore lint/correctness/useExhaustiveDependencies: src が変わると <video> を作り直すので、新しい要素で流し直す
    useEffect(() => {
        const video = ref.current;
        if (!video) return;
        const sync = () => {
            if (!videoShouldPlay({ editing, reduced, hidden: document.hidden })) {
                video.pause();
                return;
            }
            // 自動再生を断られても（省電力など）止まったコマのまま見せる
            video.play().catch(() => undefined);
        };
        sync();
        document.addEventListener('visibilitychange', sync);
        return () => document.removeEventListener('visibilitychange', sync);
    }, [editing, reduced, src]);

    // biome-ignore lint/correctness/useExhaustiveDependencies: src が変わると <video> を作り直すので、新しい要素に音を掛け直す
    useEffect(() => {
        const video = ref.current;
        if (!video) return;
        video.muted = sound.muted;
        video.volume = sound.volume;
    }, [sound.muted, sound.volume, src]);

    return (
        <div data-video-surface={entity.entityId ?? entity.id} style={surfacePlacement(entity)} className={box}>
            {data && src !== '' ? (
                // 動画を差し替えたら作り直す（src だけ変えると、止まった最初のコマのまま再生が始まらない）
                <video
                    key={src}
                    ref={ref}
                    src={src}
                    muted
                    loop={data.loop}
                    playsInline
                    preload="auto"
                    disablePictureInPicture
                    disableRemotePlayback
                    className={video({ fit: data.fit })}
                />
            ) : (
                <div className={placeholder}>動画</div>
            )}
        </div>
    );
};

const box = css({ pointerEvents: 'none' });

const video = cva({
    base: { display: 'block', w: 'full', h: 'full' },
    variants: { fit: { contain: { objectFit: 'contain' }, cover: { objectFit: 'cover' } } },
});

const placeholder = css({
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    w: 'full',
    h: 'full',
    minW: '80px',
    minH: '60px',
    border: '2px dashed',
    borderColor: 'borderStrong',
    borderRadius: '8px',
    color: 'textMuted',
    fontSize: '14px',
});
