import type { InitialEntity } from '@ubichill/shared';
import { useMemo, useState } from 'react';
import { css, cva, cx } from '@/styled-system/css';
import {
    COMPONENT_DRAG_MIME,
    decodePrefabDrag,
    ENTITY_DRAG_MIME,
    PREFAB_DRAG_MIME,
    type PrefabDragRef,
} from '../../lib/dnd';
import { describeEntity, type ImageResolver, type KindLookup, summarizeEntity } from '../../lib/entityLook';
import { type EntityPath, pathKey } from '../../lib/entityTree';
import { entityLabel } from '../../lib/stageSelection';
import { EntityLookThumb } from './EntityLookThumb';
import { Chevron, CloseIcon, EyeIcon, EyeOffIcon, PlusIcon, WarningIcon } from './hierarchyIcons';

/** 行の左端（表示・非表示の欄）の幅と、1 段の字下げ。子の線の位置もここから決める */
const HIERARCHY_EYE_PX = 22;
const HIERARCHY_CHEVRON_PX = 14;
const INDENT_PX = 14;

/** 表示・非表示の欄と開閉の欄（幅は HIERARCHY_EYE_PX・HIERARCHY_CHEVRON_PX と同じ）。「環境」の行もこれで位置をそろえる */
export const eyeSlot = css({ width: '22px', flexShrink: 0 });
export const chevronSlot = css({ width: '14px', flexShrink: 0 });
const actionSlot = css({ width: '20px' });
const struck = css({ textDecoration: 'line-through' });
const ROW_PAD_PX = 4;
const ROW_GAP_PX = 2;

/** その深さの行の、開閉の印の中心（子の線を引く位置） */
const chevronCenter = (depth: number): number =>
    ROW_PAD_PX +
    HIERARCHY_EYE_PX +
    ROW_GAP_PX +
    (depth > 0 ? depth * INDENT_PX + ROW_GAP_PX : 0) +
    HIERARCHY_CHEVRON_PX / 2;

function pathsEqual(a: EntityPath | null, b: EntityPath | null): boolean {
    if (!a || !b) return a === b;
    if (a.length !== b.length) return false;
    return a.every((v, i) => v === b[i]);
}

export interface EntityNodeProps {
    entity: InitialEntity;
    path: EntityPath;
    depth: number;
    ancestorHidden: boolean;
    selectedPath: EntityPath | null;
    selectedComponentIndex: number | null;
    dragOverKey: string | null;
    setDragOverKey: (key: string | null) => void;
    onSelectEntity: (path: EntityPath | null) => void;
    onSelectComponent: (componentIndex: number | null) => void;
    onCreateEmptyEntity: (parentPath: EntityPath | null) => void;
    onDeleteEntity: (path: EntityPath) => void;
    onDeleteComponent: (path: EntityPath, componentIndex: number) => void;
    /** 隠す・見せる（Entity の visible。部屋に入った時点で見えるか） */
    onToggleVisible: (path: EntityPath) => void;
    onDropComponent: (path: EntityPath, componentType: string) => void;
    /** プレハブをこの Entity の子として置く */
    onDropPrefab: (ref: PrefabDragRef, parent: EntityPath) => void;
    onMoveEntity: (from: EntityPath, to: EntityPath | null) => void;
    onEnterChild: (path: EntityPath) => void;
    /** 右クリックで開く context menu。 `null` を渡すと無効化。 */
    onContextMenu: ((path: EntityPath, x: number, y: number) => void) | null;
    /** entityId → その Entity の Component の参照の問題（未設定の必須参照・壊れた参照）。 */
    referenceProblems: ReadonlyMap<string, readonly string[]>;
    /** 型から部品の宣言（種類・表示名・画像）を引く */
    lookup: KindLookup;
    /** 画像の欄の値を、エディタで描ける URL にする */
    resolveImage: ImageResolver;
}

function descendantHasProblem(children: readonly InitialEntity[], problems: ReadonlyMap<string, unknown>): boolean {
    return children.some((c) => problems.has(c.id) || descendantHasProblem(c.children ?? [], problems));
}

export function EntityNode({
    entity,
    path,
    depth,
    ancestorHidden,
    selectedPath,
    selectedComponentIndex,
    dragOverKey,
    setDragOverKey,
    onSelectEntity,
    onSelectComponent,
    onCreateEmptyEntity,
    onDeleteEntity,
    onDeleteComponent,
    onToggleVisible,
    onDropComponent,
    onDropPrefab,
    onMoveEntity,
    onEnterChild,
    onContextMenu,
    referenceProblems,
    lookup,
    resolveImage,
}: EntityNodeProps) {
    // 初期は全エンティティ畳まれた状態にする (ユーザー操作で展開)。
    const [open, setOpen] = useState(false);

    const myKey = pathKey(path);
    const isDropTarget = dragOverKey === myKey;
    const hasFocus = pathsEqual(selectedPath, path);
    const selectedEntityOnly = hasFocus && selectedComponentIndex === null;
    const selfHidden = entity.visible === false;
    const effectivelyHidden = selfHidden || ancestorHidden;

    const summary = useMemo(() => summarizeEntity(entity, lookup, resolveImage), [entity, lookup, resolveImage]);
    const hasChildren = (entity.children?.length ?? 0) > 0;
    const ownProblems = referenceProblems.get(entity.id) ?? [];
    // 子は既定で畳まれているので、奥の問題も親の行で知らせる
    const problemTitle =
        ownProblems.length > 0
            ? ownProblems.join('\n')
            : !open && descendantHasProblem(entity.children ?? [], referenceProblems)
              ? '子の Entity に参照の問題があります'
              : null;

    // ドラッグ中にこの行を「自分が target」と表明する。
    const acceptDrag = (e: React.DragEvent) => {
        const types = e.dataTransfer.types;
        const copies = types.includes(COMPONENT_DRAG_MIME) || types.includes(PREFAB_DRAG_MIME);
        if (!copies && !types.includes(ENTITY_DRAG_MIME)) return;
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = copies ? 'copy' : 'move';
        if (dragOverKey !== myKey) setDragOverKey(myKey);
    };

    const handleDrop = (e: React.DragEvent) => {
        const ctype = e.dataTransfer.getData(COMPONENT_DRAG_MIME);
        const fromKey = e.dataTransfer.getData(ENTITY_DRAG_MIME);
        const prefab = decodePrefabDrag(e.dataTransfer.getData(PREFAB_DRAG_MIME));
        setDragOverKey(null);
        e.preventDefault();
        e.stopPropagation();
        if (prefab) {
            onDropPrefab(prefab, path);
        } else if (ctype) {
            onDropComponent(path, ctype);
        } else if (fromKey) {
            onMoveEntity(fromKey.split('-').map(Number), path);
        }
    };

    const handleRowClick = () => {
        if (selectedEntityOnly && hasChildren && open) {
            onEnterChild(path);
            return;
        }
        onSelectEntity(path);
        onSelectComponent(null);
    };

    return (
        <div className={css({ display: 'flex', flexDirection: 'column' })}>
            <div
                className={cx(
                    'group',
                    row({ selected: selectedEntityOnly, dim: effectivelyHidden }),
                    isDropTarget && dropTarget,
                )}
                draggable
                onDragStart={(e) => {
                    e.dataTransfer.setData(ENTITY_DRAG_MIME, myKey);
                    e.dataTransfer.effectAllowed = 'move';
                }}
                onDragOver={acceptDrag}
                onDragEnter={acceptDrag}
                onDrop={handleDrop}
                onClick={handleRowClick}
                onDoubleClick={() => {
                    if (hasChildren) onEnterChild(path);
                }}
                onContextMenu={(e) => {
                    if (!onContextMenu) return;
                    e.preventDefault();
                    e.stopPropagation();
                    // 右クリックされた行を先に選択しておく (メニュー対象が分かるように)
                    onSelectEntity(path);
                    onSelectComponent(null);
                    onContextMenu(path, e.clientX, e.clientY);
                }}
            >
                {/* 隠す・見せるは左端にまとめ、ホバーで出す（隠した行はいつも出す）。部屋でも隠れ、スイッチで出せる */}
                <button
                    type="button"
                    onClick={(ev) => {
                        ev.stopPropagation();
                        onToggleVisible(path);
                    }}
                    aria-label={selfHidden ? '見せる' : '隠す'}
                    title={selfHidden ? '見せる' : '隠す'}
                    className={cx(rowButton, eyeSlot, reveal({ pinned: selfHidden }))}
                >
                    {selfHidden ? <EyeOffIcon /> : <EyeIcon />}
                </button>
                {depth > 0 && <span aria-hidden style={{ width: depth * INDENT_PX, flexShrink: 0 }} />}
                <button
                    type="button"
                    tabIndex={hasChildren ? 0 : -1}
                    aria-label={hasChildren ? (open ? '子を畳む' : '子を開く') : undefined}
                    aria-hidden={hasChildren ? undefined : true}
                    onClick={(ev) => {
                        ev.stopPropagation();
                        if (hasChildren) setOpen((p) => !p);
                    }}
                    className={cx(chevron, chevronSlot)}
                >
                    {hasChildren && <Chevron open={open} />}
                </button>
                <EntityLookThumb
                    look={summary.look}
                    prefab={!!entity.prefab}
                    label={describeEntity(summary, !!entity.prefab)}
                />
                <span
                    title={entity.name ? `${entity.name}（${entity.id}）` : entity.id}
                    className={cx(
                        css({
                            flex: 1,
                            minW: 0,
                            ml: '6px',
                            fontSize: '12px',
                            fontWeight: '500',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                        }),
                        selfHidden && struck,
                    )}
                >
                    {entityLabel(entity)}
                </span>
                {problemTitle && (
                    <span
                        role="img"
                        aria-label={problemTitle}
                        title={problemTitle}
                        className={css({
                            flexShrink: 0,
                            display: 'inline-flex',
                            color: selectedEntityOnly ? 'textOnPrimary' : 'warning',
                        })}
                    >
                        <WarningIcon />
                    </span>
                )}
                <button
                    type="button"
                    onClick={(ev) => {
                        ev.stopPropagation();
                        onCreateEmptyEntity(path);
                    }}
                    aria-label="子 Entity を追加"
                    title="子 Entity を追加"
                    className={cx(rowButton, actionSlot, reveal({ pinned: selectedEntityOnly }))}
                >
                    <PlusIcon />
                </button>
                <button
                    type="button"
                    onClick={(ev) => {
                        ev.stopPropagation();
                        onDeleteEntity(path);
                    }}
                    aria-label="削除"
                    title="エンティティを削除"
                    className={cx(rowButton, actionSlot, reveal({ pinned: selectedEntityOnly }))}
                >
                    <CloseIcon />
                </button>
            </div>
            {open && hasChildren && (
                <div
                    className={css({
                        display: 'flex',
                        flexDirection: 'column',
                        position: 'relative',
                    })}
                >
                    <div
                        className={css({
                            position: 'absolute',
                            top: 0,
                            bottom: 0,
                            width: '1px',
                            bg: 'border',
                            pointerEvents: 'none',
                        })}
                        style={{ left: chevronCenter(depth) }}
                        aria-hidden
                    />
                    {entity.children?.map((child, ci) => (
                        <EntityNode
                            key={child.id}
                            entity={child}
                            path={[...path, ci]}
                            depth={depth + 1}
                            ancestorHidden={effectivelyHidden}
                            selectedPath={selectedPath}
                            selectedComponentIndex={selectedComponentIndex}
                            dragOverKey={dragOverKey}
                            setDragOverKey={setDragOverKey}
                            onSelectEntity={onSelectEntity}
                            onSelectComponent={onSelectComponent}
                            onCreateEmptyEntity={onCreateEmptyEntity}
                            onDeleteEntity={onDeleteEntity}
                            onDeleteComponent={onDeleteComponent}
                            onToggleVisible={onToggleVisible}
                            onDropComponent={onDropComponent}
                            onDropPrefab={onDropPrefab}
                            onMoveEntity={onMoveEntity}
                            onEnterChild={onEnterChild}
                            onContextMenu={onContextMenu}
                            referenceProblems={referenceProblems}
                            lookup={lookup}
                            resolveImage={resolveImage}
                        />
                    ))}
                </div>
            )}
        </div>
    );
}

const row = cva({
    base: {
        display: 'flex',
        alignItems: 'center',
        gap: `${ROW_GAP_PX}px`,
        minH: '28px',
        py: '3px',
        px: `${ROW_PAD_PX}px`,
        borderRadius: '6px',
        cursor: 'pointer',
    },
    variants: {
        selected: {
            true: { bg: 'primary', color: 'textOnPrimary' },
            false: { bg: 'transparent', color: 'text', _hover: { bg: 'surfaceHover' } },
        },
        // 自分か親を隠した行は薄くする
        dim: { true: { opacity: 0.45 }, false: {} },
    },
});

// ドロップ可なら outline だけで示す。bg/opacity は変えない (滞留時の暗さ回避)。
const dropTarget = css({ outline: '2px solid', outlineColor: 'primary', outlineOffset: '-2px' });

/** 行の中の小さいボタン。幅は actionSlot・eyeSlot で決める（同じ項目のクラスを 2 つ重ねない） */
const rowButton = css({
    flexShrink: 0,
    height: '20px',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    bg: 'transparent',
    border: 'none',
    color: 'inherit',
    cursor: 'pointer',
    borderRadius: '4px',
    _hover: { bg: 'surfaceAccent', color: 'text' },
});

/**
 * 行にホバーしたとき（キーボードで触れたとき）だけ出すボタン。押せる場所は見えなくても残す。
 * pinned（隠した行の目・選んだ行の追加と削除）はいつも出す。タッチの端末はホバーが無いので、そこでは常に出す。
 */
const reveal = cva({
    base: {
        opacity: 0,
        _groupHover: { opacity: 1 },
        _focusVisible: { opacity: 1 },
        '@media (hover: none)': { opacity: 1 },
    },
    variants: { pinned: { true: { opacity: 1 }, false: {} } },
});

const chevron = css({
    flexShrink: 0,
    height: '16px',
    bg: 'transparent',
    border: 'none',
    color: 'inherit',
    cursor: 'pointer',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    p: 0,
});
