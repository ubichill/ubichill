import { useEffect, useMemo, useRef, useState } from 'react';
import { css, cx } from '@/styled-system/css';
import type { AvailableEntityKind } from '../../hooks/useAvailableEntityKinds';
import { componentPickerSections } from '../../lib/componentPicker';
import { COMPONENT_DRAG_MIME } from '../../lib/dnd';
import { KindThumb } from '../PartIcon';

interface ComponentPickerProps {
    availableKinds: AvailableEntityKind[];
    onAdd: (type: string) => void;
}

const thumbBox = css({
    width: '40px',
    height: '40px',
    flexShrink: 0,
    bg: 'surface',
    borderRadius: '4px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    color: 'textSubtle',
});

const pickerRow = css({
    width: '100%',
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
    p: '8px 12px',
    bg: 'transparent',
    border: 'none',
    textAlign: 'left',
    cursor: 'pointer',
    _hover: { bg: 'surfaceAccent' },
    _focusVisible: { bg: 'surfaceAccent', outline: 'none' },
});

const sectionHeading = css({
    position: 'sticky',
    top: 0,
    zIndex: 1,
    p: '6px 12px 4px',
    bg: 'background',
    fontSize: '11px',
    fontWeight: '600',
    color: 'textMuted',
});

/**
 * 新しい Component の追加。押すと見た目の画像つきの一覧を種類（見た目・スクリプト・データ）ごとに開き、選ぶとそのまま追加する。
 * アセット欄の Component をここへドラッグしても追加できる。
 */
export function ComponentPicker({ availableKinds, onAdd }: ComponentPickerProps) {
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState('');
    const [dragOver, setDragOver] = useState(false);
    const root = useRef<HTMLDivElement>(null);
    const sections = useMemo(() => componentPickerSections(availableKinds, query), [availableKinds, query]);

    useEffect(() => {
        if (!open) return;
        const close = (e: MouseEvent | KeyboardEvent) => {
            if (e instanceof KeyboardEvent ? e.key === 'Escape' : !root.current?.contains(e.target as Node))
                setOpen(false);
        };
        document.addEventListener('mousedown', close);
        document.addEventListener('keydown', close);
        return () => {
            document.removeEventListener('mousedown', close);
            document.removeEventListener('keydown', close);
        };
    }, [open]);

    const add = (type: string) => {
        onAdd(type);
        setOpen(false);
        setQuery('');
    };

    return (
        <div
            ref={root}
            onDragOver={(e) => {
                if (e.dataTransfer.types.includes(COMPONENT_DRAG_MIME)) {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'copy';
                    setDragOver(true);
                }
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
                const type = e.dataTransfer.getData(COMPONENT_DRAG_MIME);
                setDragOver(false);
                if (!type) return;
                e.preventDefault();
                onAdd(type);
            }}
            className={css({
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
                pt: '8px',
                borderTopWidth: '1px',
                borderTopStyle: 'dashed',
                borderTopColor: 'border',
                outline: dragOver ? '2px dashed' : 'none',
                outlineColor: 'primary',
                outlineOffset: '2px',
                borderRadius: '4px',
            })}
        >
            <button
                type="button"
                aria-expanded={open}
                onClick={() => setOpen((v) => !v)}
                className={css({
                    width: '100%',
                    p: '8px 12px',
                    bg: 'background',
                    color: 'text',
                    border: '1px solid',
                    borderColor: open ? 'primary' : 'border',
                    borderRadius: '8px',
                    fontSize: '13px',
                    fontWeight: '600',
                    textAlign: 'left',
                    cursor: 'pointer',
                    _hover: { borderColor: 'primary' },
                })}
            >
                コンポーネントを追加
            </button>
            {open && (
                <div
                    className={css({
                        border: '1px solid',
                        borderColor: 'border',
                        borderRadius: '8px',
                        bg: 'background',
                        overflow: 'hidden',
                    })}
                >
                    <input
                        type="search"
                        // biome-ignore lint/a11y/noAutofocus: 開いた一覧の絞り込みにすぐ入力できるようにする
                        autoFocus
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder="名前・型で絞り込む"
                        aria-label="追加する Component を絞り込む"
                        className={css({
                            width: '100%',
                            p: '8px 12px',
                            fontSize: '13px',
                            bg: 'transparent',
                            color: 'text',
                            border: 'none',
                            borderBottomWidth: '1px',
                            borderBottomStyle: 'solid',
                            borderBottomColor: 'border',
                            outline: 'none',
                        })}
                    />
                    <div
                        role="group"
                        aria-label="追加できる Component"
                        className={css({ maxHeight: '320px', overflowY: 'auto' })}
                    >
                        {sections.map((section) => (
                            <section key={section.category} aria-label={section.label}>
                                <h3 className={sectionHeading}>{section.label}</h3>
                                <ul>
                                    {section.items.map(({ kind, label }) => (
                                        <li key={kind.kind}>
                                            <button type="button" onClick={() => add(kind.kind)} className={pickerRow}>
                                                <span className={thumbBox}>
                                                    <KindThumb kind={kind} />
                                                </span>
                                                <span className={css({ minWidth: 0 })}>
                                                    <span
                                                        className={css({
                                                            display: 'block',
                                                            fontSize: '13px',
                                                            fontWeight: '600',
                                                            color: 'text',
                                                        })}
                                                    >
                                                        {label}
                                                    </span>
                                                    <span
                                                        className={cx(
                                                            css({
                                                                display: 'block',
                                                                fontSize: '11px',
                                                                color: 'textSubtle',
                                                            }),
                                                            css({ overflowWrap: 'anywhere' }),
                                                        )}
                                                    >
                                                        {kind.kind}
                                                    </span>
                                                </span>
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                            </section>
                        ))}
                    </div>
                    {sections.length === 0 && (
                        <p className={css({ p: '12px', fontSize: '13px', color: 'textMuted' })}>
                            {query ? '一致する Component はありません' : '追加できる Component がありません'}
                        </p>
                    )}
                </div>
            )}
        </div>
    );
}
