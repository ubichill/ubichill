import type { InitialEntity } from '@ubichill/shared';
import { useCallback, useEffect, useState } from 'react';
import { css, cva } from '@/styled-system/css';
import { decodePrefabDrag, ENTITY_DRAG_MIME, PREFAB_DRAG_MIME, type PrefabDragRef, ROOT_DROP_KEY } from '../../lib/dnd';
import type { EntityPath } from '../../lib/entityTree';
import { EntityContextMenu, type EntityContextMenuItem } from './EntityContextMenu';
import { EntityNode } from './EntityNode';
import { LandscapeIcon, PlusIcon } from './hierarchyIcons';

interface EditorHierarchyProps {
    entities: InitialEntity[];
    selectedPath: EntityPath | null;
    selectedComponentIndex: number | null;
    hiddenPaths: Set<string>;
    onSelectEntity: (path: EntityPath | null) => void;
    onSelectComponent: (componentIndex: number | null) => void;
    onCreateEmptyEntity: (parentPath: EntityPath | null) => void;
    onDeleteEntity: (path: EntityPath) => void;
    onDeleteComponent: (path: EntityPath, componentIndex: number) => void;
    onToggleHidden: (path: EntityPath) => void;
    onDropComponent: (path: EntityPath, componentType: string) => void;
    /** プレハブを落としたとき（parent=null ならルート） */
    onDropPrefab: (ref: PrefabDragRef, parent: EntityPath | null) => void;
    /** Entity を別 Entity の子へ移動 (to=null なら root 末尾) */
    onMoveEntity: (from: EntityPath, to: EntityPath | null) => void;
    /** ダブルクリックで最初の子に降りる */
    onEnterChild: (path: EntityPath) => void;
    /** subtree をクリップボードへ */
    onCopyEntity: (path: EntityPath) => void;
    /** クリップボードから貼り付け (parentPath=null ならルート) */
    onPasteEntity: (parentPath: EntityPath | null) => void;
    /** subtree をクローンして自分のすぐ下に sibling として配置 */
    onDuplicateEntity: (path: EntityPath) => void;
    /** クリップボードに何か入っているか (paste メニューの有効/無効判定) */
    hasClipboard: boolean;
    /** entityId → 参照の問題の説明。行に印を出す。 */
    referenceProblems: ReadonlyMap<string, readonly string[]>;
    /** 一番上の「環境」を押したとき（Entity の選択を外し、右に環境の欄を出す） */
    onSelectEnvironment: () => void;
}

interface ContextMenuState {
    path: EntityPath;
    x: number;
    y: number;
}

export function EditorHierarchy({
    entities,
    selectedPath,
    selectedComponentIndex,
    hiddenPaths,
    onSelectEntity,
    onSelectComponent,
    onCreateEmptyEntity,
    onDeleteEntity,
    onDeleteComponent,
    onToggleHidden,
    onDropComponent,
    onDropPrefab,
    onMoveEntity,
    onEnterChild,
    onCopyEntity,
    onPasteEntity,
    onDuplicateEntity,
    hasClipboard,
    referenceProblems,
    onSelectEnvironment,
}: EditorHierarchyProps) {
    // ドラッグ中にハイライトする drop ターゲットの key (path-key または ROOT_DROP_KEY)。
    // 1 つだけ保持するので state が滞留しない。dragend で必ず null にする。
    const [dragOverKey, setDragOverKey] = useState<string | null>(null);
    const clearDragHover = useCallback(() => setDragOverKey(null), []);
    useEffect(() => {
        // dragend は source 上で発火しバブルするので window で全部受け取れる。
        // ドロップ成功/失敗/Esc キャンセル すべてで発火する → 滞留を防ぐ唯一の信頼できる経路。
        window.addEventListener('dragend', clearDragHover);
        return () => window.removeEventListener('dragend', clearDragHover);
    }, [clearDragHover]);

    // ── 右クリック context menu ─────────────────────────────
    const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
    const openContextMenu = useCallback((path: EntityPath, x: number, y: number) => {
        setContextMenu({ path, x, y });
    }, []);
    const closeContextMenu = useCallback(() => setContextMenu(null), []);

    // メニュー項目 (右クリック対象の path に応じて build)
    const buildMenuItems = (path: EntityPath): EntityContextMenuItem[] => [
        {
            label: 'コピー',
            onClick: () => onCopyEntity(path),
        },
        {
            label: '複製',
            onClick: () => onDuplicateEntity(path),
        },
        {
            label: '貼り付け (子として)',
            onClick: () => onPasteEntity(path),
            disabled: !hasClipboard,
        },
        {
            label: '子 Entity を追加',
            onClick: () => onCreateEmptyEntity(path),
            separatorAbove: true,
        },
        {
            label: '削除',
            onClick: () => onDeleteEntity(path),
            danger: true,
            separatorAbove: true,
        },
    ];

    // ルートメニュー (ヒエラルキーパネル本体の右クリック; 個別 Entity 行は別メニュー)
    const buildRootMenuItems = (): EntityContextMenuItem[] => [
        {
            label: 'ルートに Entity を追加',
            onClick: () => onCreateEmptyEntity(null),
        },
        {
            label: 'ルートに貼り付け',
            onClick: () => onPasteEntity(null),
            disabled: !hasClipboard,
        },
    ];

    // ヘッダー / パネル空白部の右クリック → ルートメニュー (EntityNode は stopPropagation 済)
    const openRootMenu = (e: React.MouseEvent) => {
        e.preventDefault();
        setContextMenu({ path: [], x: e.clientX, y: e.clientY });
    };

    const acceptRootDrag = (e: React.DragEvent) => {
        const prefab = e.dataTransfer.types.includes(PREFAB_DRAG_MIME);
        if (!prefab && !e.dataTransfer.types.includes(ENTITY_DRAG_MIME)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = prefab ? 'copy' : 'move';
        setDragOverKey(ROOT_DROP_KEY);
    };

    return (
        <aside
            className={css({
                bg: 'surface',
                borderRight: '1px solid',
                borderColor: 'border',
                display: 'flex',
                flexDirection: 'column',
                overflow: 'hidden',
                minH: 0,
                width: 'full',
                height: 'full',
            })}
            onContextMenu={openRootMenu}
        >
            <div
                className={css({
                    padding: '8px 12px',
                    borderBottom: '1px solid',
                    borderColor: 'border',
                    flexShrink: 0,
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                })}
            >
                <span
                    className={css({
                        fontSize: '11px',
                        fontWeight: '600',
                        color: 'textMuted',
                        textTransform: 'uppercase',
                        letterSpacing: '0.06em',
                    })}
                >
                    ヒエラルキー{' '}
                    <span className={css({ color: 'textSubtle', fontWeight: '500' })}>({entities.length})</span>
                </span>
                <button
                    type="button"
                    onClick={() => onCreateEmptyEntity(null)}
                    title="空の Entity を追加"
                    className={css({
                        padding: '4px 10px',
                        bg: 'primary',
                        color: 'textOnPrimary',
                        border: 'none',
                        borderRadius: '6px',
                        fontSize: '11px',
                        fontWeight: '600',
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        _hover: { opacity: 0.9 },
                    })}
                >
                    <PlusIcon /> Entity
                </button>
            </div>
            <button
                type="button"
                onClick={onSelectEnvironment}
                aria-pressed={selectedPath === null}
                className={environmentRow({ selected: selectedPath === null })}
            >
                <LandscapeIcon />
                環境
            </button>
            <div
                className={css({
                    flex: 1,
                    overflowY: 'auto',
                    overflowX: 'hidden',
                    padding: '4px',
                    minH: 0,
                    outline: '2px dashed transparent',
                    outlineOffset: '-4px',
                    '&::-webkit-scrollbar': { width: '6px' },
                    '&::-webkit-scrollbar-thumb': { backgroundColor: 'primarySubtle', borderRadius: '4px' },
                })}
                style={{
                    outlineColor: dragOverKey === ROOT_DROP_KEY ? 'var(--colors-primary, #007aff)' : 'transparent',
                }}
                onClick={(e) => {
                    if (e.target === e.currentTarget) onSelectEntity(null);
                }}
                onDragOver={acceptRootDrag}
                onDragEnter={acceptRootDrag}
                onDrop={(e) => {
                    const fromKey = e.dataTransfer.getData(ENTITY_DRAG_MIME);
                    const prefab = decodePrefabDrag(e.dataTransfer.getData(PREFAB_DRAG_MIME));
                    setDragOverKey(null);
                    if (prefab) {
                        e.preventDefault();
                        onDropPrefab(prefab, null);
                        return;
                    }
                    if (!fromKey) return;
                    e.preventDefault();
                    e.stopPropagation();
                    onMoveEntity(fromKey.split('-').map(Number), null);
                }}
                // 個別 Entity 行は EntityNode 側で stopPropagation する。
                // ここに届くのは「空白 / gap / padding 上の右クリック」と「aside 全体」だけ。
                onContextMenu={openRootMenu}
            >
                {entities.length === 0 ? (
                    <div
                        className={css({
                            padding: '12px',
                            fontSize: '12px',
                            color: 'textSubtle',
                            textAlign: 'center',
                        })}
                    >
                        まだエンティティがありません。「+ Entity」を押すか、アセットから drop してください。
                    </div>
                ) : (
                    entities.map((entity, i) => (
                        <EntityNode
                            key={entity.id}
                            entity={entity}
                            path={[i]}
                            depth={0}
                            ancestorHidden={false}
                            hiddenPaths={hiddenPaths}
                            selectedPath={selectedPath}
                            selectedComponentIndex={selectedComponentIndex}
                            dragOverKey={dragOverKey}
                            setDragOverKey={setDragOverKey}
                            onSelectEntity={onSelectEntity}
                            onSelectComponent={onSelectComponent}
                            onCreateEmptyEntity={onCreateEmptyEntity}
                            onDeleteEntity={onDeleteEntity}
                            onDeleteComponent={onDeleteComponent}
                            onToggleHidden={onToggleHidden}
                            onDropComponent={onDropComponent}
                            onDropPrefab={onDropPrefab}
                            onMoveEntity={onMoveEntity}
                            onEnterChild={onEnterChild}
                            onContextMenu={openContextMenu}
                            referenceProblems={referenceProblems}
                        />
                    ))
                )}
            </div>
            {contextMenu && (
                <EntityContextMenu
                    x={contextMenu.x}
                    y={contextMenu.y}
                    items={contextMenu.path.length === 0 ? buildRootMenuItems() : buildMenuItems(contextMenu.path)}
                    onClose={closeContextMenu}
                />
            )}
        </aside>
    );
}

const environmentRow = cva({
    base: {
        flexShrink: 0,
        display: 'flex',
        alignItems: 'center',
        gap: '6px',
        margin: '4px 4px 0',
        padding: '6px 8px 6px 26px',
        borderRadius: '6px',
        border: 'none',
        fontSize: '13px',
        textAlign: 'left',
        cursor: 'pointer',
    },
    variants: {
        selected: {
            true: { bg: 'primary', color: 'textOnPrimary' },
            false: { bg: 'transparent', color: 'text', _hover: { bg: 'surfaceHover' } },
        },
    },
});
