import type { StoredFile } from '@ubichill/shared';
import { HudIcon } from '@/components/hud/HudIcon';
import { css, cva } from '@/styled-system/css';

/**
 * ドライブのファイルの小さな見本。動画は最初のあたりのコマを出し（再生はしない）、動画・動く画像は角に印を付ける。
 * 大きさは size（一覧の行・選ぶ画面のマス）。
 */
export function StoredFileThumb({ file, size }: { file: StoredFile; size: 'row' | 'tile' }) {
    return (
        <span className={frame({ size })}>
            {file.kind === 'world-video' ? (
                // #t で最初のあたりのコマを見本に出す（Safari は preload="metadata" だけだと何も描かない）
                <video src={`${file.url}#t=0.1`} muted playsInline preload="metadata" className={media} />
            ) : (
                <img src={file.url} alt="" loading="lazy" decoding="async" className={media} />
            )}
            {file.kind !== 'world-image' && (
                <span className={badge}>
                    <HudIcon
                        name={file.kind === 'world-video' ? 'play' : 'loop'}
                        size={12}
                        filled={file.kind === 'world-video'}
                    />
                </span>
            )}
        </span>
    );
}

const frame = cva({
    base: {
        position: 'relative',
        display: 'block',
        flexShrink: 0,
        overflow: 'hidden',
        bg: 'surfaceAccent',
        border: '1px solid',
        borderColor: 'border',
        borderRadius: '8px',
        lineHeight: 0,
    },
    variants: {
        size: {
            row: { w: '64px', h: '64px' },
            tile: { w: 'full', aspectRatio: '1 / 1' },
        },
    },
});

const media = css({ w: 'full', h: 'full', objectFit: 'cover', pointerEvents: 'none' });

const badge = css({
    position: 'absolute',
    right: '1',
    bottom: '1',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    w: '20px',
    h: '20px',
    borderRadius: 'full',
    bg: 'chipLabelBg',
    color: 'white',
});
