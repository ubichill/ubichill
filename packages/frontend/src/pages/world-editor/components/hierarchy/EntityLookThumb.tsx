import { CORE_COMPONENT_TYPES } from '@ubichill/core-components';
import { useState } from 'react';
import { PreviewImage } from '@/components/mods/PreviewImage';
import { css, cva } from '@/styled-system/css';
import { ENTITY_LOOK_SIZE, type EntityLook } from '../../lib/entityLook';
import { PartIcon } from '../PartIcon';
import { PrefabIcon } from './hierarchyIcons';

const ICON_SIZE = 14;

/**
 * ヒエラルキーの行の頭に出す、その Entity の見た目（画像・文字・UI の四角）か部品の絵。
 * プレハブは右下に印を付ける。
 */
export function EntityLookThumb({ look, prefab, label }: { look: EntityLook; prefab: boolean; label: string }) {
    return (
        <span role="img" aria-label={label} title={label} className={frame}>
            <span className={face({ dark: look.kind === 'text' && look.onDark })}>
                <LookBody look={look} />
            </span>
            {prefab && (
                <span className={prefabBadge}>
                    <PrefabIcon size={8} />
                </span>
            )}
        </span>
    );
}

function LookBody({ look }: { look: EntityLook }) {
    switch (look.kind) {
        case 'image':
            return look.src ? (
                <LookImage key={look.src} src={look.src} crop={look.crop} />
            ) : (
                <PartIcon type={CORE_COMPONENT_TYPES.image} category="visual" size={ICON_SIZE} />
            );
        case 'text':
            // 作者の色（schema で #RRGGBB に限っている）
            return (
                <span className={glyph} style={{ color: look.color }}>
                    {look.glyph}
                </span>
            );
        case 'box':
            return (
                <span
                    className={box({ outlined: look.border === null && look.fill !== null })}
                    style={{
                        width: look.width,
                        height: look.height,
                        borderRadius: look.radius,
                        background: look.fill ?? undefined,
                        borderColor: look.border ?? undefined,
                    }}
                />
            );
        case 'part':
            return (
                <PreviewImage
                    source={look.thumbnail}
                    alt=""
                    fallback={<PartIcon type={look.type} category={look.category} size={ICON_SIZE} />}
                />
            );
        case 'group':
            return <GroupIcon />;
        case 'empty':
            return <span className={emptyMark} />;
    }
}

/** 読めない画像は画像の部品の絵に戻す */
function LookImage({ src, crop }: { src: string; crop: boolean }) {
    const [failed, setFailed] = useState(false);
    if (failed) return <PartIcon type={CORE_COMPONENT_TYPES.image} category="visual" size={ICON_SIZE} />;
    return (
        <img
            src={src}
            alt=""
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            draggable={false}
            onError={() => setFailed(true)}
            className={lookImage({ crop })}
        />
    );
}

const lookImage = cva({
    base: { w: 'full', h: 'full', display: 'block' },
    variants: { crop: { true: { objectFit: 'cover' }, false: { objectFit: 'contain' } } },
});

/** 子をまとめる Entity（部品なし・子あり） */
function GroupIcon() {
    return (
        <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            width={ICON_SIZE}
            height={ICON_SIZE}
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinejoin="round"
        >
            <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
        </svg>
    );
}

const frame = css({
    position: 'relative',
    flexShrink: 0,
    width: `${ENTITY_LOOK_SIZE}px`,
    height: `${ENTITY_LOOK_SIZE}px`,
});

/** 見た目の面（画像は角丸の中に切る。プレハブの印は面の外にはみ出す） */
const face = cva({
    base: {
        width: 'full',
        height: 'full',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
        borderRadius: '4px',
        color: 'textSubtle',
    },
    variants: {
        dark: { true: { bg: 'text' }, false: { bg: 'background' } },
    },
});

const glyph = css({ fontSize: '13px', fontWeight: '700', lineHeight: 1 });

const box = cva({
    base: { display: 'block', flexShrink: 0, borderWidth: '1.5px', borderStyle: 'solid', borderColor: 'transparent' },
    variants: {
        // 枠線の無い塗りだけの四角は、明るい地に溶けないよう薄い線で囲む
        outlined: { true: { outline: '1px solid', outlineColor: 'border', outlineOffset: '-1px' }, false: {} },
    },
});

const emptyMark = css({
    width: '10px',
    height: '10px',
    borderRadius: '2px',
    border: '1.5px dashed',
    borderColor: 'borderStrong',
});

const prefabBadge = css({
    position: 'absolute',
    right: '-3px',
    bottom: '-3px',
    width: '12px',
    height: '12px',
    borderRadius: '999px',
    bg: 'primary',
    color: 'textOnPrimary',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '0 0 0 1.5px token(colors.surface)',
});
