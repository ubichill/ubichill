import { useEffect, useState } from 'react';
import { WorldIdentityBadge } from '@/components/worlds/WorldIdentityBadge';
import type { OwnedWorld } from '@/lib/profile/profileApi';
import { isResignable } from '@/lib/worlds/worldProblems';
import { css, cva } from '@/styled-system/css';
import { WorldEditInfo } from './WorldEditInfo';

/** ワールドのカード。`editable` なら編集・署名・削除のメニューを出す（設定のワールド管理）。 */
export function OwnedWorldCard({
    world,
    editable,
    onEdit,
    onOpen,
    onDelete,
    onRemix,
    canRemix,
    onSign,
}: {
    world: OwnedWorld;
    editable: boolean;
    onEdit: () => void;
    onOpen: () => void;
    onDelete?: () => void;
    onRemix?: (url: string) => void;
    canRemix?: boolean;
    onSign?: () => Promise<void>;
}) {
    const [menuOpen, setMenuOpen] = useState(false);
    const [signing, setSigning] = useState(false);

    // メニュー外クリックで閉じる
    useEffect(() => {
        if (!menuOpen) return;
        const close = () => setMenuOpen(false);
        window.addEventListener('click', close);
        return () => window.removeEventListener('click', close);
    }, [menuOpen]);

    return (
        <div className={card({ editable })}>
            {onDelete && (
                <div
                    className={css({
                        position: 'absolute',
                        top: '8px',
                        right: '8px',
                        zIndex: 1,
                    })}
                >
                    <button
                        type="button"
                        aria-label="メニュー"
                        title="メニュー"
                        onClick={(e) => {
                            e.stopPropagation();
                            setMenuOpen((p) => !p);
                        }}
                        className={css({
                            width: '28px',
                            height: '28px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            bg: 'surfaceAccent',
                            color: 'text',
                            border: 'none',
                            borderRadius: '50%',
                            cursor: 'pointer',
                            _hover: { bg: 'surfaceHover' },
                        })}
                    >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                            <circle cx="5" cy="12" r="2" />
                            <circle cx="12" cy="12" r="2" />
                            <circle cx="19" cy="12" r="2" />
                        </svg>
                    </button>
                    {menuOpen && (
                        <div
                            className={css({
                                position: 'absolute',
                                top: '34px',
                                right: '0',
                                minWidth: '160px',
                                bg: 'surface',
                                border: '1px solid',
                                borderColor: 'border',
                                borderRadius: '8px',
                                boxShadow: 'card',
                                overflow: 'hidden',
                            })}
                            onClick={(e) => e.stopPropagation()}
                        >
                            {onRemix && world.url && !world.problem && (
                                <button
                                    type="button"
                                    disabled={!canRemix}
                                    title={canRemix ? undefined : '作成数の上限です'}
                                    className={menuItem()}
                                    onClick={() => {
                                        setMenuOpen(false);
                                        if (world.url) onRemix(world.url);
                                    }}
                                >
                                    新しくリミックス
                                </button>
                            )}
                            <button
                                type="button"
                                onClick={() => {
                                    setMenuOpen(false);
                                    onDelete();
                                }}
                                className={menuItem({ danger: true })}
                            >
                                削除
                            </button>
                        </div>
                    )}
                </div>
            )}
            <button
                type="button"
                onClick={onOpen}
                aria-label={`${world.displayName} の詳細`}
                className={cover({ editable })}
            >
                {world.thumbnail ? (
                    <img
                        src={world.thumbnail}
                        alt={world.displayName}
                        loading="lazy"
                        decoding="async"
                        className={css({ width: '100%', height: '100%', objectFit: 'cover' })}
                    />
                ) : (
                    <div
                        className={css({
                            width: '100%',
                            height: '100%',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            color: 'textSubtle',
                        })}
                    >
                        <svg
                            width="32"
                            height="32"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.5"
                        >
                            <circle cx="12" cy="12" r="10" />
                            <path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
                        </svg>
                    </div>
                )}
            </button>
            <div className={css({ p: '3', display: 'flex', flexDirection: 'column', gap: '2', flex: 1, minW: 0 })}>
                <div className={editable ? css({ pr: '8' }) : undefined}>
                    <h3
                        className={css({
                            fontSize: '15px',
                            fontWeight: '600',
                            color: 'text',
                            overflowWrap: 'anywhere',
                        })}
                    >
                        {world.displayName}
                    </h3>
                    {editable && <WorldEditInfo world={world} />}
                </div>
                {!editable && world.description && (
                    <p
                        className={css({
                            fontSize: '12px',
                            color: 'textMuted',
                            lineHeight: '1.4',
                            lineClamp: 2,
                        })}
                    >
                        {world.description}
                    </p>
                )}
                <div
                    className={css({
                        display: 'flex',
                        flexWrap: 'wrap',
                        alignItems: 'center',
                        gap: '4px 8px',
                        fontSize: '11px',
                        color: 'textSubtle',
                        mt: 'auto',
                        '& > span': { whiteSpace: 'nowrap' },
                    })}
                >
                    <span>
                        {world.capacity.default}〜{world.capacity.max}人
                    </span>
                    <span>v{world.version}</span>
                    {editable && world.remixOf && (
                        <span className={css({ fontWeight: '600', color: 'textMuted' })}>リミックス</span>
                    )}
                    {editable && <WorldIdentityBadge identity={world.identity} />}
                    {editable && world.visibility === 'private' && <span>プライベート</span>}
                </div>
                {editable && world.problem && (
                    <p className={css({ fontSize: '11px', color: 'errorText', lineHeight: '1.4' })}>
                        {isResignable(world)
                            ? '署名の形式が古いため配信していません。「署名して公開」で署名し直してください（内容は変わりません）'
                            : `${world.problem}。編集して公開し直してください`}
                    </p>
                )}
                {editable && !onSign && world.identity?.status === 'verified' && !world.identity.author && (
                    <p className={css({ fontSize: '11px', color: 'textMuted', lineHeight: '1.4' })}>
                        作者を確認できない鍵（取り消し済みなど）で署名されているため、一覧に公開されていません。上の「公開」欄から署名し直せます
                    </p>
                )}
                {editable && (
                    <div className={css({ display: 'flex', flexWrap: 'wrap', gap: '2' })}>
                        <button type="button" onClick={onEdit} className={action({ intent: 'edit' })}>
                            編集
                        </button>
                        {onSign && (
                            <button
                                type="button"
                                title="署名がないため一覧に公開されていません"
                                disabled={signing}
                                onClick={async () => {
                                    setSigning(true);
                                    await onSign();
                                    setSigning(false);
                                }}
                                className={action({ intent: 'sign' })}
                            >
                                {signing ? '署名中…' : '署名して公開'}
                            </button>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
}

const card = cva({
    base: {
        display: 'flex',
        flexDirection: 'column',
        bg: 'surface',
        border: '1px solid',
        borderColor: 'border',
        borderRadius: '14px',
        overflow: 'hidden',
        position: 'relative',
        _hover: { borderColor: 'borderStrong' },
    },
    variants: { editable: { true: { flexDirection: 'row' } } },
});

const cover = cva({
    base: {
        display: 'block',
        width: '100%',
        height: '100px',
        bg: 'secondary',
        border: 'none',
        p: 0,
        cursor: 'pointer',
        overflow: 'hidden',
    },
    variants: {
        editable: {
            true: {
                width: 'min(26%, 180px)',
                height: 'auto',
                position: 'relative',
                '& > img': { position: 'absolute', inset: 0 },
            },
        },
    },
});

const action = cva({
    base: {
        px: '3',
        py: '2',
        borderRadius: '8px',
        border: '1px solid',
        borderColor: 'border',
        fontSize: '12px',
        fontWeight: '600',
        cursor: 'pointer',
        _disabled: { opacity: 0.4, cursor: 'not-allowed' },
    },
    variants: {
        intent: {
            edit: {
                minW: '72px',
                bg: 'primary',
                borderColor: 'primary',
                color: 'textOnPrimary',
                _hover: { bg: 'primaryHover' },
            },
            sign: { bg: 'surface', color: 'text', _hover: { bg: 'surfaceHover' } },
        },
    },
});

const menuItem = cva({
    base: {
        width: '100%',
        padding: '8px 12px',
        bg: 'transparent',
        border: 'none',
        color: 'text',
        fontSize: '13px',
        textAlign: 'left',
        cursor: 'pointer',
        _hover: { bg: 'surfaceHover' },
        _disabled: { opacity: 0.5, cursor: 'not-allowed' },
    },
    variants: { danger: { true: { color: 'errorText', _hover: { bg: 'errorBg' } } } },
});
