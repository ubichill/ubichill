import { useEffect, useRef, useState } from 'react';
import { css } from '@/styled-system/css';
import { useDialogLayer } from './dialogLayer';

interface ConfirmModalProps {
    isOpen: boolean;
    message: string;
    onConfirm: () => void;
    onCancel: () => void;
}

/** 開いたまま文が差し替わったとき、「確認」を押せない時間（ms） */
export const CONFIRM_REARM_MS = 800;

/**
 * 共通の確認モーダルコンポーネント。
 * 確かめる画面は 1 つで、後から来た確認は文だけを差し替える。開いたまま文が変わったら少しの間「確認」を押せなくし、
 * 前の確認のつもりで、差し替えた先（mod の頼んだ行き先など）を確かめてしまわないようにする。
 */
export function ConfirmModal({ isOpen, message, onConfirm, onCancel }: ConfirmModalProps) {
    const [visible, setVisible] = useState(false);
    const [armed, setArmed] = useState(true);
    const shown = useRef<string | null>(null);
    useEffect(() => {
        if (!isOpen) {
            shown.current = null;
            setArmed(true);
            return;
        }
        const previous = shown.current;
        shown.current = message;
        if (previous === null || previous === message) return;
        setArmed(false);
        const timer = setTimeout(() => setArmed(true), CONFIRM_REARM_MS);
        return () => clearTimeout(timer);
    }, [isOpen, message]);

    useEffect(() => {
        if (isOpen) {
            requestAnimationFrame(() => setVisible(true));
        } else {
            setVisible(false);
        }
    }, [isOpen]);

    useDialogLayer(onCancel, isOpen);

    if (!isOpen) return null;

    return (
        <div
            className={css({
                position: 'fixed',
                inset: 0,
                zIndex: 10020,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                transition: 'opacity 0.2s ease',
            })}
            style={{
                backgroundColor: 'rgba(0, 0, 0, 0.7)',
                backdropFilter: 'blur(4px)',
                WebkitBackdropFilter: 'blur(4px)',
                opacity: visible ? 1 : 0,
            }}
            onClick={onCancel}
        >
            <div
                className={css({
                    width: '100%',
                    maxWidth: '400px',
                    mx: '4',
                    bg: 'surfaceAccent',
                    borderRadius: '16px',
                    p: '24px',
                    boxShadow: 'modal',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '24px',
                    transition: 'opacity 0.2s ease, transform 0.2s ease',
                })}
                style={{
                    opacity: visible ? 1 : 0,
                    transform: visible ? 'scale(1)' : 'scale(0.96)',
                }}
                role="alertdialog"
                aria-modal="true"
                onClick={(e) => e.stopPropagation()}
            >
                <p
                    className={css({
                        fontSize: '16px',
                        color: 'text',
                        textAlign: 'center',
                        lineHeight: '1.5',
                        whiteSpace: 'pre-wrap',
                    })}
                >
                    {message}
                </p>
                <div className={css({ display: 'flex', gap: '12px', justifyContent: 'center' })}>
                    <button
                        type="button"
                        onClick={onCancel}
                        className={css({
                            flex: 1,
                            padding: '10px 0',
                            borderRadius: '8px',
                            border: 'none',
                            backgroundColor: 'secondary',
                            color: 'text',
                            fontSize: '14px',
                            fontWeight: '500',
                            cursor: 'pointer',
                            transition: 'background-color 0.2s ease, opacity 0.2s ease',
                            _hover: { opacity: 0.8 },
                        })}
                    >
                        キャンセル
                    </button>
                    <button
                        type="button"
                        onClick={onConfirm}
                        disabled={!armed}
                        className={css({
                            flex: 1,
                            padding: '10px 0',
                            borderRadius: '8px',
                            border: 'none',
                            backgroundColor: 'primary',
                            color: 'white',
                            fontSize: '14px',
                            fontWeight: '500',
                            cursor: 'pointer',
                            transition: 'background-color 0.2s ease, opacity 0.2s ease',
                            _hover: { backgroundColor: 'primaryHover' },
                            _disabled: { opacity: 0.5, cursor: 'default' },
                        })}
                    >
                        確認
                    </button>
                </div>
            </div>
        </div>
    );
}
