import { type IMAGE_MOTIONS, ImageDataSchema, readCoreData } from '@ubichill/core-components';
import type { ComponentInstance } from '@ubichill/shared';
import type React from 'react';
import { useReducedMotion } from '@/lib/settings/motionSetting';
import { css, cva } from '@/styled-system/css';
import { useEditorPreview } from './editorPreview';
import { motionPhase } from './parallax';
import { useStillFrame } from './stillFrame';
import { surfacePlacement } from './surfacePlacement';

type ImageMotion = (typeof IMAGE_MOTIONS)[number];

/** 動きの 1 往復の秒（keyframes は panda.config.ts。秒はここだけに書き、style で渡す）。 */
const MOTION_PERIOD: Record<Exclude<ImageMotion, 'none'>, number> = {
    sway: 5.5,
    float: 4.5,
    breathe: 6.5,
    flicker: 3.2,
};

/** `core:image` の面。ワールド作者が置いた画像を描く。画像がまだ無ければ枠だけ出す（置き忘れに気づけるように）。 */
export const CoreImageSurface: React.FC<{ entity: ComponentInstance }> = ({ entity }) => {
    const parsed = readCoreData(ImageDataSchema, entity.data ?? {});
    const entityId = entity.entityId ?? entity.id;
    const data = parsed.success ? parsed.data : null;
    const reduced = useReducedMotion();
    const editing = useEditorPreview();
    // エディタで編集中は止める（枠と見た目をそろえる）
    const motion: ImageMotion = data && !reduced && !editing ? data.motion : 'none';
    // 動きを減らすときは、動く画像（GIF・動く WebP）も最初のコマで止める
    const stillFrame = useStillFrame(data?.src || undefined, reduced);
    return (
        // 動くときは端が切れないよう、枠の外にはみ出してよい
        <div
            data-image-surface={entityId}
            style={{ ...surfacePlacement(entity), ...(motion !== 'none' ? { overflow: 'visible' } : {}) }}
        >
            {data && data.src !== '' ? (
                <img
                    src={stillFrame ?? data.src}
                    alt={data.alt}
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    draggable={false}
                    className={image({ fit: data.fit, motion })}
                    style={
                        motion === 'none'
                            ? undefined
                            : {
                                  animationDuration: `${MOTION_PERIOD[motion]}s`,
                                  animationDelay: `${motionPhase(entityId, MOTION_PERIOD[motion])}s`,
                              }
                    }
                />
            ) : (
                <div className={placeholder}>画像</div>
            )}
        </div>
    );
};

const image = cva({
    base: { display: 'block', w: 'full', h: 'full', userSelect: 'none' },
    variants: {
        fit: { contain: { objectFit: 'contain' }, cover: { objectFit: 'cover' }, fill: { objectFit: 'fill' } },
        motion: {
            none: {},
            // 根元（下の真ん中）を軸にゆれる
            sway: { transformOrigin: '50% 100%', animation: 'ubiSway 1s ease-in-out infinite alternate' },
            float: { animation: 'ubiFloat 1s ease-in-out infinite alternate' },
            breathe: { transformOrigin: '50% 100%', animation: 'ubiBreathe 1s ease-in-out infinite alternate' },
            flicker: { animation: 'ubiFlicker 1s linear infinite' },
        },
    },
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
