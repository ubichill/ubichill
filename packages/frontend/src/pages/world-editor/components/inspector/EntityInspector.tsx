import type { InitialEntity } from '@ubichill/shared';
import { useMemo } from 'react';
import { css } from '@/styled-system/css';
import { idleButtonScripts } from '@/world/entityButton';
import type { AvailableEntityKind } from '../../hooks/useAvailableEntityKinds';
import { ComponentCard } from './ComponentCard';
import { ComponentPicker } from './ComponentPicker';
import { EditorNotices } from './EditorNotices';
import { EntityHeader } from './EntityHeader';
import { NumField, Section } from './primitives';
import { TagsEditor } from './TagsEditor';

interface EntityInspectorProps {
    entity: InitialEntity;
    /** Hierarchy 等から渡される「最初に展開しておく Component の index」。 */
    initiallyExpandedComponentIndex: number | null;
    availableKinds: AvailableEntityKind[];
    /** entityRef/entityRefArray フィールドの D&D 解決に使うワールド全体の Entity ツリー。 */
    allEntities: InitialEntity[];
    /** true なら子 Entity (transform は親基準の相対座標) */
    isChild: boolean;
    /** W/H の上限として使うワールドサイズ。 */
    worldSize?: { width: number; height: number };
    onChange: (updater: (prev: InitialEntity) => InitialEntity) => void;
    onAddComponent: (type: string) => void;
    onDeleteComponent: (componentIndex: number) => void;
    onDeleteEntity: () => void;
    /** entityId は編集を始めたときの Entity（確定までに選び直しても、そちらは変えない） */
    onRenameEntity: (entityId: string, newId: string) => void;
    /** 表示名を変える（空なら外す） */
    onSetName: (entityId: string, name: string) => void;
    /** この Entity の Component の参照の問題（未設定の必須参照・動画面の競合など）。 */
    referenceProblems: readonly string[];
}

const IDLE_PORTAL_NOTICE =
    'ボタンで動く、インスタンスを出るもの（ポータル・リミックス）は最初の 1 つだけです。これは動きません';

/** UI のボタンを押しても動かない Component の位置（2 つ目からのインスタンスを出るもの）。 */
function idleComponentIndexes(entity: InitialEntity): ReadonlySet<number> {
    const parts = entity.components.map((c, index) => ({
        id: String(index),
        type: c.type,
        data: c.data,
        entityId: entity.id,
    }));
    return new Set(idleButtonScripts(parts, entity.id).map(Number));
}

/**
 * Entity 編集ペインのトップレベル composer。
 * 各セクションは個別ファイルに分割済 (EntityHeader / TagsEditor / ComponentCard 等)。
 */
export function EntityInspector({
    entity,
    initiallyExpandedComponentIndex,
    availableKinds,
    allEntities,
    isChild,
    worldSize,
    onChange,
    onAddComponent,
    onDeleteComponent,
    onDeleteEntity,
    onRenameEntity,
    onSetName,
    referenceProblems,
}: EntityInspectorProps) {
    const t = entity.transform;
    const updateTransform = (patch: Partial<typeof t>) =>
        onChange((prev) => ({ ...prev, transform: { ...prev.transform, ...patch } }));
    const maxW = worldSize?.width;
    const maxH = worldSize?.height;
    const idleScripts = useMemo(() => idleComponentIndexes(entity), [entity]);

    return (
        <div
            className={css({
                bg: 'surface',
                borderRadius: '12px',
                p: '4',
                display: 'flex',
                flexDirection: 'column',
                gap: '4',
            })}
        >
            <EntityHeader entity={entity} onDelete={onDeleteEntity} onRename={onRenameEntity} onSetName={onSetName} />
            <EditorNotices messages={referenceProblems} />

            <Section label={isChild ? 'Transform (親基準)' : 'Transform'}>
                <div className={css({ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '2' })}>
                    <NumField label="X" value={t.x} onChange={(v) => updateTransform({ x: v })} />
                    <NumField label="Y" value={t.y} onChange={(v) => updateTransform({ y: v })} />
                    <NumField
                        label="W"
                        value={t.w ?? 0}
                        max={maxW}
                        onChange={(v) => updateTransform({ w: v || undefined })}
                    />
                    <NumField
                        label="H"
                        value={t.h ?? 0}
                        max={maxH}
                        onChange={(v) => updateTransform({ h: v || undefined })}
                    />
                    <NumField label="Z" value={t.z ?? 0} onChange={(v) => updateTransform({ z: v })} />
                    <NumField
                        label="Rotation"
                        value={t.rotation ?? 0}
                        onChange={(v) => updateTransform({ rotation: v })}
                    />
                </div>
            </Section>

            <div className={css({ display: 'flex', flexDirection: 'column', gap: '1' })}>
                <label
                    className={css({
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '8px',
                        fontSize: '12px',
                        fontWeight: '600',
                        color: 'text',
                    })}
                >
                    <input
                        type="checkbox"
                        checked={entity.visible !== false}
                        // 見えるときは書かない（YAML に既定値を増やさない）
                        onChange={(e) =>
                            onChange((prev) => ({ ...prev, visible: e.target.checked ? undefined : false }))
                        }
                    />
                    最初から見せる
                </label>
                <span className={css({ fontSize: '11px', color: 'textSubtle' })}>
                    外すと、インスタンスに入った時点では見えません（子も）。スイッチで出せます。
                </span>
            </div>

            <Section label="Tags">
                <TagsEditor
                    tags={entity.tags ?? []}
                    onChange={(next) => onChange((prev) => ({ ...prev, tags: next }))}
                />
            </Section>

            <div className={css({ display: 'flex', flexDirection: 'column', gap: '2' })}>
                <div className={css({ fontSize: '12px', fontWeight: '600', color: 'text' })}>Components</div>
                {entity.components.length === 0 ? (
                    <div className={css({ fontSize: '12px', color: 'textSubtle' })}>
                        コンポーネントがありません。下から追加するか、アセットからドロップしてください。
                    </div>
                ) : (
                    entity.components.map((c, ci) => (
                        <ComponentCard
                            // 選んだ Entity が変わったら作り直す（ドロップを断った理由などの状態を別の Entity に持ち越さない）
                            key={`${entity.id}/${c.id ?? ci}/${c.type}`}
                            component={c}
                            componentIndex={ci}
                            dataFields={availableKinds.find((k) => k.kind === c.type)?.dataFields}
                            known={availableKinds.some((k) => k.kind === c.type)}
                            viewKind={availableKinds.find((k) => k.kind === c.type)?.viewKind}
                            allEntities={allEntities}
                            initiallyExpanded={ci === initiallyExpandedComponentIndex}
                            notices={idleScripts.has(ci) ? [IDLE_PORTAL_NOTICE] : undefined}
                            onChange={onChange}
                            onDelete={() => onDeleteComponent(ci)}
                        />
                    ))
                )}
                <ComponentPicker availableKinds={availableKinds} onAdd={onAddComponent} />
            </div>
        </div>
    );
}
