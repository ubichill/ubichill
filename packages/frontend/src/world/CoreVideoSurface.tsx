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

/** 操作として数えるイベント。押し始め（pointerdown）や Esc はブラウザが操作と数えない */
const ACTIVATION_EVENTS = ['pointerup', 'keyup', 'click', 'touchend'] as const;

/**
 * 見る人がページを一度でも操作したか（音のある再生をブラウザが許すか）。操作したら true のまま。
 * mod の UI は伝播を止めるので、capture で聞く。数えられたかはブラウザに聞く（数えられる前に音を出すと、動画ごと止まる）。
 */
function useUserActivated(): boolean {
    const [activated, setActivated] = useState(() => navigator.userActivation?.hasBeenActive ?? false);
    useEffect(() => {
        if (activated) return;
        const check = () => {
            if (navigator.userActivation?.hasBeenActive ?? true) setActivated(true);
        };
        for (const type of ACTIVATION_EVENTS) window.addEventListener(type, check, { capture: true });
        return () => {
            for (const type of ACTIVATION_EVENTS) window.removeEventListener(type, check, { capture: true });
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
        const element = ref.current;
        if (!element) return;
        const sync = () => {
            if (!videoShouldPlay({ editing, reduced, hidden: document.hidden })) {
                element.pause();
                return;
            }
            // 繰り返さない動画は、終わったらタブを戻しても最初から流し直さない
            if (element.ended) return;
            // 自動再生を断られても（省電力など）止まったコマのまま見せる。操作した後にもう一度流す（下の音の effect）
            element.play().catch(() => undefined);
        };
        sync();
        document.addEventListener('visibilitychange', sync);
        return () => document.removeEventListener('visibilitychange', sync);
    }, [editing, reduced, src]);

    // biome-ignore lint/correctness/useExhaustiveDependencies: src が変わると <video> を作り直すので、新しい要素に音を掛け直す
    useEffect(() => {
        const element = ref.current;
        if (!element) return;
        element.muted = sound.muted;
        element.volume = sound.volume;
        const stalled = element.paused && !element.ended;
        if (!activated || !stalled || !videoShouldPlay({ editing, reduced, hidden: document.hidden })) return;
        // 操作の前に断られた再生を流し直す。音のある再生を断られたら、音なしで流す
        element.play().catch(() => {
            element.muted = true;
            element.play().catch(() => undefined);
        });
    }, [sound.muted, sound.volume, activated, src]);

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
                    className={videoFit({ fit: data.fit })}
                />
            ) : (
                <div className={placeholder}>動画</div>
            )}
        </div>
    );
};

const box = css({ pointerEvents: 'none' });

const videoFit = cva({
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
