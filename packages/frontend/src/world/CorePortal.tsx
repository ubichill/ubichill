import type { ComponentInstance } from '@ubichill/shared';
import type React from 'react';
import { useState } from 'react';
import { css } from '@/styled-system/css';
import { shownItem, useFeedBinding } from './feedBinding';
import { LockIcon, PeopleIcon, PortalIcon } from './partIcons';
import { portal, portalImage, portalLockShade, portalName, portalWindow } from './portalLook';
import { ScriptBadge } from './ScriptBadge';
import { surfacePlacement } from './surfacePlacement';
import { useEntityScript } from './useEntityScript';
import { usePortalDestination } from './usePortalDestination';

const DEFAULT_LABEL = 'ポータル';

/**
 * `core:portal`（ポータル）。行き先のワールドのサムネイルを丸い窓に出し、上に名前を出す。押すと、行き先のワールドの
 * パブリックの部屋へ移る（移り方は SNS の画面が決める。usePortalNavigation）。行き先が無い・移り方が渡されていない
 * （world.html・エディタ）ときは押せない。行き先がプライベートのワールドなら鍵を出して押せない。
 * フィードの部品を指したポータル（source・item）は、その何件目かのインスタンスのワールドと人数を出し、
 * 件が無ければ固定のワールドを出す（それも無ければ薄く出して押せない）。エディタでは、件が無ければ見本を薄く出す。
 */
export const CorePortal: React.FC<{ entity: ComponentInstance }> = ({ entity }) => {
    const { script, onButton, ready, run } = useEntityScript(entity);
    const portalScript = script?.kind === 'portal' ? script : null;
    const binding = useFeedBinding({ source: portalScript?.source ?? '', item: portalScript?.item ?? 1 });
    const via = binding.kind === 'item' ? binding.item : null;
    const sample = binding.kind === 'item' && binding.sample;
    // 押したら、見せている件へ移る（読み直した一覧にまだあれば）
    const shownFeedItem = shownItem(binding);
    // フィードの先が決まっている間は、固定のワールドを引かない
    const destination = usePortalDestination(via ? null : (portalScript?.target ?? null)) ?? null;
    const [failedThumbnail, setFailedThumbnail] = useState<string | null>(null);
    const entityId = entity.entityId ?? entity.id;
    const name = script?.label || via?.worldName || destination?.name || DEFAULT_LABEL;
    const locked = !via && destination?.locked === true;
    // フィードだけで固定のワールドが無く、今だれもいない
    // 読んだうえで件が無く、固定のワールドも無い（読み込み中・読む口が無いときは出さない）
    const quiet = binding.kind === 'missing' && !portalScript?.target;
    const shown = via?.thumbnail ?? destination?.thumbnail;
    const thumbnail = shown && shown !== failedThumbnail ? shown : null;
    if (onButton) return <ScriptBadge entity={entity} label={name} icon={<PortalIcon size={12} />} />;
    return (
        <div
            data-portal={entityId}
            className={sample ? sampleLook : undefined}
            style={{ ...surfacePlacement(entity), pointerEvents: 'auto' }}
        >
            <button
                type="button"
                className={portal}
                disabled={!ready(shownFeedItem) || locked || quiet}
                title={
                    locked
                        ? 'プライベートのワールドには、ポータルから入れません'
                        : quiet
                          ? '今はにぎわっているインスタンスがありません'
                          : undefined
                }
                onClick={() => run(name, shownFeedItem)}
            >
                <span className={portalName}>{name}</span>
                {/* だれもいない間は、眠っているように薄く出す */}
                <span className={quiet ? quietFrame : frame}>
                    <span className={portalWindow}>
                        {thumbnail ? (
                            <img
                                src={thumbnail}
                                alt=""
                                draggable={false}
                                referrerPolicy="no-referrer"
                                onError={() => setFailedThumbnail(thumbnail)}
                                className={portalImage}
                            />
                        ) : (
                            !locked && <PortalIcon size="40%" strokeWidth={1.6} />
                        )}
                    </span>
                    {locked && (
                        <span className={portalLockShade}>
                            <LockIcon size="30%" />
                        </span>
                    )}
                </span>
                {via && (
                    <span className={caption}>
                        {/* 名前の欄に作者の書いた名前を出しているときは、行き先のワールドの名前もここに出す */}
                        {script?.label && <span className={captionWorld}>{via.worldName}</span>}
                        <PeopleIcon size={13} />
                        <span>{via.people}</span>
                        <span className={srOnly}>人</span>
                    </span>
                )}
                {quiet && <span className={caption}>今はだれもいません</span>}
            </button>
        </div>
    );
};

/** エディタの見本（まだフィードに件が無い）は薄く出す */
const sampleLook = css({ opacity: 0.55 });
const frame = css({ position: 'relative', display: 'block', w: 'full' });
const quietFrame = css({ position: 'relative', display: 'block', w: 'full', opacity: 0.45 });
const caption = css({
    display: 'inline-flex',
    alignItems: 'center',
    gap: '1',
    maxW: 'full',
    px: '2',
    py: '0.5',
    bg: 'background',
    color: 'textMuted',
    borderRadius: 'full',
    fontSize: '12px',
    whiteSpace: 'nowrap',
});
const captionWorld = css({ overflow: 'hidden', textOverflow: 'ellipsis', mr: '1' });
const srOnly = css({ srOnly: true });
