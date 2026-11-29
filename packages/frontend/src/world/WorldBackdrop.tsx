import type { WorldEnvironmentData } from '@ubichill/shared';
import type React from 'react';
import { type RefObject, useEffect, useRef } from 'react';
import { useReducedMotion } from '@/lib/settings/motionSetting';
import { css } from '@/styled-system/css';
import { backgroundImageStyle } from './backgroundImage';
import { loopFadeCanvasSize, loopFadeSeconds } from './backgroundVideoLoop';
import { EntityRenderer } from './EntityRenderer';
import { backdropMediaBox, backgroundMediaPlace, SCROLL_X_VAR, SCROLL_Y_VAR } from './parallax';
import { useStillFrame } from './stillFrame';

/**
 * スクロールする要素の量を、祖先の要素に CSS 変数で書く（視差・奥の層が読む）。
 * React の state にしないのは、スクロールのたびに描き直さないため。
 */
export function useScrollVariables(
    scrollRef: RefObject<HTMLElement | null>,
    targetRef: RefObject<HTMLElement | null>,
    active: boolean,
): void {
    useEffect(() => {
        const scroller = scrollRef.current;
        const target = targetRef.current;
        if (!active || !scroller || !target) return;
        const write = () => {
            target.style.setProperty(SCROLL_X_VAR, `${scroller.scrollLeft}px`);
            target.style.setProperty(SCROLL_Y_VAR, `${scroller.scrollTop}px`);
        };
        write();
        scroller.addEventListener('scroll', write, { passive: true });
        return () => scroller.removeEventListener('scroll', write);
    }, [scrollRef, targetRef, active]);
}

/** 背景（画像・動画）を描く場所。部屋とエディタ、奥の層とワールドの中で同じ答えにする */
function useBackgroundMediaPlace(environment: WorldEnvironmentData, still: boolean): 'world' | 'backdrop' | null {
    const reduced = useReducedMotion();
    if (!environment.backgroundImage && !environment.backgroundVideo) return null;
    return backgroundMediaPlace(environment.backgroundParallax, still || reduced);
}

/**
 * 奥の層（ワールドの後ろ・画面いっぱい）。背景の色と、`overlay: 'backdrop'` の Entity を描く。
 * 背景の画像・動画は、ワールドより遅く動かすとき（視差 1 未満）だけここに描く（それ以外は {@link WorldBackground}）。
 * ポインタは受けない（ワールドが上にある）。
 */
export const WorldBackdrop: React.FC<{
    environment: WorldEnvironmentData;
    entityIds: readonly string[];
    /** 部屋は画面に固定（fixed）、エディタのプレビューは枠の中（absolute） */
    position: 'fixed' | 'absolute';
    zIndex?: number;
    /** エディタで編集中は視差を消す（選択の枠と見た目をそろえる） */
    still?: boolean;
}> = ({ environment, entityIds, position, zIndex, still = false }) => {
    const place = useBackgroundMediaPlace(environment, still);
    return (
        <div
            aria-hidden
            data-ubi-mod-surface
            data-world-backdrop
            className={layer}
            style={{ position, zIndex, backgroundColor: environment.backgroundColor }}
        >
            {place === 'backdrop' && (
                <BackgroundMedia
                    environment={environment}
                    box={backdropMediaBox(environment.backgroundParallax, environment.worldSize, false)}
                />
            )}
            {entityIds.map((id) => (
                <EntityRenderer key={id} entityId={id} />
            ))}
        </div>
    );
};

/**
 * ワールドの中（スクロールする要素の中、最初の子）に描く背景の画像・動画。ワールドといっしょに動くとき（視差 1・止めるとき）だけ描く。
 * ブラウザがスクロールといっしょに動かすので、慣性スクロールでも遅れない。
 */
export const WorldBackground: React.FC<{ environment: WorldEnvironmentData; still?: boolean }> = ({
    environment,
    still = false,
}) =>
    useBackgroundMediaPlace(environment, still) === 'world' ? (
        <BackgroundMedia environment={environment} box={inWorldBox} />
    ) : null;

const inWorldBox: React.CSSProperties = { position: 'absolute', inset: 0 };

/** 背景の画像（動きを減らすときは止めたコマ）と動画 */
const BackgroundMedia: React.FC<{ environment: WorldEnvironmentData; box: React.CSSProperties }> = ({
    environment,
    box,
}) => {
    const reduced = useReducedMotion();
    const stillFrame = useStillFrame(environment.backgroundImage, reduced);
    const image = backgroundImageStyle(environment, stillFrame);
    return (
        <div aria-hidden className={mediaBox} style={{ ...box, ...image }}>
            {environment.backgroundVideo && (
                // 動画を差し替えたら作り直す（src だけ変えると、止まった最初のコマのまま再生が始まらない）
                <BackgroundVideo
                    key={environment.backgroundVideo}
                    src={environment.backgroundVideo}
                    paused={reduced}
                    fade={loopFadeSeconds(environment.backgroundVideoFade)}
                />
            )}
        </div>
    );
};

// isolation: エディタでは奥の層に z の重なりが無いので、中の Entity の z がワールドの上に出ないよう閉じ込める
const layer = css({ inset: 0, overflow: 'hidden', pointerEvents: 'none', isolation: 'isolate' });
const mediaBox = css({ pointerEvents: 'none' });

/**
 * 背景の動画。音なし・くり返し。動きを減らすときとタブが裏にあるときは止める（止めたコマを見せる）。
 * fade 秒があれば、最後まで来たら最後のコマを写した絵を重ねて最初に戻し、その絵を消していく（つなぎ目の飛びを隠す）。
 * 2 本目の動画を並べて流さないのは、4K を 2 本同時に展開させないため。
 */
const BackgroundVideo: React.FC<{ src: string; paused: boolean; fade: number }> = ({ src, paused, fade }) => {
    const ref = useRef<HTMLVideoElement>(null);
    const lastFrameRef = useRef<HTMLCanvasElement>(null);
    useEffect(() => {
        const video = ref.current;
        if (!video) return;
        const sync = () => {
            if (paused || document.hidden) {
                video.pause();
                return;
            }
            // 自動再生を断られても（省電力など）止まったコマのまま見せる
            video.play().catch(() => undefined);
        };
        sync();
        document.addEventListener('visibilitychange', sync);
        return () => document.removeEventListener('visibilitychange', sync);
    }, [paused]);
    useEffect(() => {
        const video = ref.current;
        const canvas = lastFrameRef.current;
        if (!video || !canvas || fade <= 0) return;
        const restart = () => {
            for (const running of canvas.getAnimations()) running.cancel();
            const size = loopFadeCanvasSize({ width: video.videoWidth, height: video.videoHeight });
            const context = size ? canvas.getContext('2d') : null;
            if (size && context) {
                canvas.width = size.width;
                canvas.height = size.height;
                context.drawImage(video, 0, 0, size.width, size.height);
                // 止めたままのアニメーションは最初のコマ（不透明）を見せ続ける。最初に戻ってから消し始める
                const vanish = canvas.animate([{ opacity: 1 }, { opacity: 0 }], {
                    duration: fade * 1000,
                    easing: 'ease-in-out',
                    fill: 'both',
                });
                vanish.pause();
                const start = () => {
                    if (vanish.playState === 'paused') vanish.play();
                };
                video.addEventListener('seeked', start, { once: true });
                // 戻れなかったときに最後のコマで止まったままにしない
                window.setTimeout(start, LOOP_SEEK_GRACE_MS);
            }
            video.currentTime = 0;
            video.play().catch(() => undefined);
        };
        video.addEventListener('ended', restart);
        return () => {
            video.removeEventListener('ended', restart);
            for (const running of canvas.getAnimations()) running.cancel();
        };
    }, [fade]);
    return (
        <div className={videoBox}>
            <video
                ref={ref}
                className={media}
                src={src}
                muted
                loop={fade <= 0}
                playsInline
                preload="auto"
                disablePictureInPicture
                disableRemotePlayback
            />
            {fade > 0 && <canvas ref={lastFrameRef} className={lastFrame} />}
        </div>
    );
};

const LOOP_SEEK_GRACE_MS = 1000;
const videoBox = css({ position: 'relative', w: 'full', h: 'full' });
const media = css({ display: 'block', w: 'full', h: 'full', objectFit: 'cover' });
const lastFrame = css({ position: 'absolute', inset: 0, w: 'full', h: 'full', objectFit: 'cover', opacity: 0 });
