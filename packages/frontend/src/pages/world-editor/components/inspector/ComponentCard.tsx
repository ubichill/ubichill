import { CORE_COMPONENT_TYPES } from '@ubichill/core-components';
import { useEditorSchema } from '@ubichill/react';
import {
    type EntityComponentDef,
    type InitialEntity,
    OVERLAY_MODES,
    type OverlayMode,
    PARALLAX_RANGE,
    resolveOverlayMode,
} from '@ubichill/shared';
import { useEffect, useMemo, useState } from 'react';
import { css } from '@/styled-system/css';
import type { DataFields } from '../../hooks/useAvailableEntityKinds';
import { parseComponentDataJson } from '../../lib/componentData';
import { uiMarkupNotices } from '../../lib/uiMarkupNotices';
import { CloseIcon } from '../hierarchy/hierarchyIcons';
import { ColliderDataFields } from './ColliderDataFields';
import { DataFormFields } from './DataFormFields';
import { EditorNotices } from './EditorNotices';
import { Chevron, LogicOnlyBadge, MiniTab, NumberInput, NumField, RenderKindBadge, Section } from './primitives';
import { inputStyle, mergeDataFields, textareaStyle } from './shared';

interface ComponentCardProps {
    component: EntityComponentDef;
    componentIndex: number;
    dataFields?: DataFields;
    /** このコンポーネント型が既知（マニフェストに存在）か。既知なら未宣言キーの追加を禁止する。 */
    known: boolean;
    /** 見た目の描画方式（canvasTargets / ui:render capability から自動判定）。'logic' は見た目なし。 */
    viewKind?: 'jsx' | 'canvas' | 'logic';
    /** entityRef/entityRefArray フィールドの D&D 解決に使うワールド全体の Entity ツリー。 */
    allEntities?: InitialEntity[];
    initiallyExpanded: boolean;
    /** この Component について作者に知らせること（畳んでいても見せる） */
    notices?: readonly string[];
    onChange: (updater: (prev: InitialEntity) => InitialEntity) => void;
    onDelete: () => void;
}

/** 既知だがスキーマを持たない（= 編集可能設定が無い）コンポーネント用の空スキーマ（参照固定）。 */
const EMPTY_SCHEMA: DataFields = {};

const NO_NOTICES: readonly string[] = [];

const OVERLAY_MODE_LABELS: Record<(typeof OVERLAY_MODES)[number], string> = {
    'top-left': '左上を基準',
    'top-right': '右上を基準',
    'bottom-left': '左下を基準',
    'bottom-right': '右下を基準',
    fill: '画面全体（配置はmod側が決める）',
    backdrop: '奥の層（ワールドの後ろの画面全体。背景を描く mod）',
};

/**
 * 1 Component のアコーディオン Card。
 * 開閉ヘッダー + 開いた時の中身 (フォーム / JSON タブ切替) を持つ。
 */
export function ComponentCard({
    component,
    componentIndex,
    dataFields,
    known,
    viewKind,
    allEntities,
    initiallyExpanded,
    notices = NO_NOTICES,
    onChange,
    onDelete,
}: ComponentCardProps) {
    const [expanded, setExpanded] = useState(initiallyExpanded);

    // 編集可能パラメータの正本は worker の Ubi.state（起動時にホストへ報告）。
    // プレビューで worker が走ると registry に届くのでそれを優先しつつ、manifest 由来の
    // dataFields と合成する。entityRef/entityRefArray は manifest 専用なので、state の
    // 型推論で上書きされないよう mergeDataFields が守る。
    // 既知コンポーネントでスキーマが無い場合は空スキーマ（= 自由なキー追加を禁止）。
    // 未知コンポーネントのみ undefined（自由入力可）にする。
    const runtimeSchema = useEditorSchema(component.type) as DataFields | undefined;
    const fields = useMemo(
        () => mergeDataFields(dataFields, runtimeSchema) ?? (known ? EMPTY_SCHEMA : undefined),
        [dataFields, runtimeSchema, known],
    );

    useEffect(() => {
        if (initiallyExpanded) setExpanded(true);
    }, [initiallyExpanded]);

    return (
        <div
            className={css({
                border: '1px solid',
                borderColor: 'border',
                borderRadius: '8px',
                bg: 'background',
                overflow: 'hidden',
            })}
        >
            <div
                onClick={() => setExpanded((p) => !p)}
                className={css({
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '8px 10px',
                    cursor: 'pointer',
                    _hover: { bg: 'surfaceHover' },
                })}
            >
                <Chevron open={expanded} />
                {viewKind === 'jsx' || viewKind === 'canvas' ? <RenderKindBadge kind={viewKind} /> : <LogicOnlyBadge />}
                <span className={css({ flex: 1, fontSize: '13px', fontWeight: '600', color: 'text' })}>
                    {component.type}
                </span>
                <button
                    type="button"
                    onClick={(e) => {
                        e.stopPropagation();
                        onDelete();
                    }}
                    title="このコンポーネントを削除"
                    className={css({
                        width: '22px',
                        height: '22px',
                        bg: 'transparent',
                        color: 'errorText',
                        border: '1px solid',
                        borderColor: 'border',
                        borderRadius: '4px',
                        fontSize: '12px',
                        cursor: 'pointer',
                        _hover: { borderColor: 'errorLight' },
                    })}
                >
                    <CloseIcon />
                </button>
            </div>
            {notices.length > 0 && (
                <div className={css({ px: '10px', pb: '8px' })}>
                    <EditorNotices messages={notices} />
                </div>
            )}
            {expanded && (
                <div
                    className={css({
                        padding: '10px',
                        borderTop: '1px solid',
                        borderColor: 'border',
                        bg: 'surface',
                    })}
                >
                    <ComponentTransformEditor
                        component={component}
                        componentIndex={componentIndex}
                        viewKind={viewKind}
                        onChange={onChange}
                    />
                    <ComponentDataEditor
                        component={component}
                        componentIndex={componentIndex}
                        dataFields={fields}
                        allEntities={allEntities}
                        onChange={onChange}
                    />
                </div>
            )}
        </div>
    );
}

// ============================================
// Component 単位の transform 上書き
// ============================================

type TransformOverride = NonNullable<EntityComponentDef['transform']>;

/**
 * 同一 Entity 上の他 Component と占有領域(位置/サイズ)が衝突しないよう、
 * この Component だけの transform 上書きを編集する。未指定なら Entity 全体の transform を継承する。
 */
function ComponentTransformEditor({
    component,
    componentIndex,
    viewKind,
    onChange,
}: {
    component: EntityComponentDef;
    componentIndex: number;
    viewKind: ComponentCardProps['viewKind'];
    onChange: (updater: (prev: InitialEntity) => InitialEntity) => void;
}) {
    const override = component.transform;
    const setOverride = (next: TransformOverride | undefined) => {
        onChange((prev) => ({
            ...prev,
            components: prev.components.map((c, i) => (i === componentIndex ? { ...c, transform: next } : c)),
        }));
    };
    const patch = (p: Partial<TransformOverride>) => setOverride({ ...override, ...p });

    const setOverlay = (next: EntityComponentDef['overlay']) => {
        onChange((prev) => ({
            ...prev,
            components: prev.components.map((c, i) => (i === componentIndex ? { ...c, overlay: next } : c)),
        }));
    };
    const overlayMode = resolveOverlayMode(component.overlay);
    const setParallax = (value: number) => {
        const next = Math.min(PARALLAX_RANGE.max, Math.max(PARALLAX_RANGE.min, value));
        onChange((prev) => ({
            ...prev,
            components: prev.components.map((c, i) =>
                i === componentIndex ? { ...c, parallax: next === 1 ? undefined : next } : c,
            ),
        }));
    };

    return (
        <Section label="位置 / サイズ">
            <label
                className={css({
                    display: 'flex',
                    alignItems: 'center',
                    gap: '2',
                    fontSize: '11px',
                    color: 'textMuted',
                    cursor: 'pointer',
                })}
            >
                <input
                    type="checkbox"
                    checked={overlayMode !== null}
                    onChange={(e) => setOverlay(e.target.checked ? 'top-left' : undefined)}
                />
                画面固定（ワールドスクロールの影響を受けないHUDとして描画する）
            </label>
            {overlayMode !== null && (
                <label
                    className={css({
                        display: 'flex',
                        alignItems: 'center',
                        gap: '2',
                        fontSize: '11px',
                        color: 'textMuted',
                        pl: '4',
                    })}
                >
                    画面上の位置
                    <select
                        name="overlay-anchor"
                        value={overlayMode}
                        onChange={(e) => setOverlay(e.target.value as OverlayMode)}
                        className={inputStyle}
                    >
                        {OVERLAY_MODES.map((m) => (
                            <option key={m} value={m}>
                                {OVERLAY_MODE_LABELS[m]}
                            </option>
                        ))}
                    </select>
                </label>
            )}
            {/* canvas で描く mod・見た目の無い Component には視差が効かないので出さない */}
            {overlayMode === null && viewKind !== 'canvas' && viewKind !== 'logic' && (
                // biome-ignore lint/a11y/noLabelWithoutControl: NumberInput が input を内包している
                <label className={css({ display: 'flex', flexDirection: 'column', gap: '1' })}>
                    <span className={css({ fontSize: '11px', color: 'textMuted' })}>
                        視差（1 はワールドと同じ・0 に近いほど奥・1
                        より大きいと手前。見た目だけで当たり判定は動かない。子の Entity には引き継がない）
                    </span>
                    <NumberInput
                        value={component.parallax ?? 1}
                        step={0.1}
                        onChange={setParallax}
                        className={inputStyle}
                    />
                </label>
            )}
            <label
                className={css({
                    display: 'flex',
                    alignItems: 'center',
                    gap: '2',
                    fontSize: '11px',
                    color: 'textMuted',
                    cursor: 'pointer',
                })}
            >
                <input
                    type="checkbox"
                    checked={override !== undefined}
                    onChange={(e) => setOverride(e.target.checked ? {} : undefined)}
                />
                このComponentだけ個別に指定する（Entity全体のtransformを継承しない）
            </label>
            {override !== undefined && (
                <div className={css({ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '2' })}>
                    <NumField label="X (絶対)" value={override.x ?? 0} onChange={(v) => patch({ x: v })} />
                    <NumField label="Y (絶対)" value={override.y ?? 0} onChange={(v) => patch({ y: v })} />
                    <NumField
                        label="Scale"
                        value={override.scale ?? 1}
                        onChange={(v) => patch({ scale: v || undefined })}
                    />
                    <NumField label="Z" value={override.z ?? 0} onChange={(v) => patch({ z: v })} />
                    <NumField
                        label="Rotation"
                        value={override.rotation ?? 0}
                        onChange={(v) => patch({ rotation: v })}
                    />
                </div>
            )}
        </Section>
    );
}

// ============================================
// フォーム / JSON タブ切替
// ============================================

function ComponentDataEditor({
    component,
    componentIndex,
    dataFields,
    allEntities,
    onChange,
}: {
    component: EntityComponentDef;
    componentIndex: number;
    dataFields?: DataFields;
    allEntities?: InitialEntity[];
    onChange: (updater: (prev: InitialEntity) => InitialEntity) => void;
}) {
    const [dataTab, setDataTab] = useState<'form' | 'json'>('form');
    const [jsonText, setJsonText] = useState(() => JSON.stringify(component.data ?? {}, null, 2));
    const [jsonError, setJsonError] = useState('');

    useEffect(() => {
        setJsonText(JSON.stringify(component.data ?? {}, null, 2));
        setJsonError('');
    }, [component]);

    const data = (component.data as Record<string, unknown> | undefined) ?? {};
    // 入力のたびに描き直すので、markup が変わったときだけ解析する
    const markup = component.type === CORE_COMPONENT_TYPES.ui && typeof data.markup === 'string' ? data.markup : '';
    const markupNotices = useMemo(() => uiMarkupNotices(markup), [markup]);
    const setData = (next: Record<string, unknown>) => {
        onChange((prev) => ({
            ...prev,
            components: prev.components.map((c, i) => (i === componentIndex ? { ...c, data: next } : c)),
        }));
        setJsonText(JSON.stringify(next, null, 2));
        setJsonError('');
    };

    return (
        <div className={css({ display: 'flex', flexDirection: 'column', gap: '2' })}>
            <div className={css({ display: 'flex', gap: '4px', alignSelf: 'flex-end' })}>
                <MiniTab active={dataTab === 'form'} onClick={() => setDataTab('form')} label="フォーム" />
                <MiniTab active={dataTab === 'json'} onClick={() => setDataTab('json')} label="JSON" />
            </div>
            {dataTab === 'form' ? (
                component.type === CORE_COMPONENT_TYPES.collider ? (
                    <ColliderDataFields data={data} onChange={setData} />
                ) : component.type === CORE_COMPONENT_TYPES.ui ? (
                    <>
                        <DataFormFields
                            data={data}
                            dataFields={dataFields}
                            allEntities={allEntities}
                            onChange={setData}
                        />
                        <EditorNotices messages={markupNotices} />
                    </>
                ) : (
                    <DataFormFields data={data} dataFields={dataFields} allEntities={allEntities} onChange={setData} />
                )
            ) : (
                <DataJsonField
                    text={jsonText}
                    error={jsonError}
                    onChange={(text) => {
                        setJsonText(text);
                        const parsed = parseComponentDataJson(text);
                        if (!parsed.ok) {
                            setJsonError(parsed.error);
                            return;
                        }
                        onChange((prev) => ({
                            ...prev,
                            components: prev.components.map((c, i) =>
                                i === componentIndex ? { ...c, data: parsed.data } : c,
                            ),
                        }));
                        setJsonError('');
                    }}
                />
            )}
        </div>
    );
}

function DataJsonField({ text, error, onChange }: { text: string; error: string; onChange: (text: string) => void }) {
    return (
        <div className={css({ display: 'flex', flexDirection: 'column', gap: '2px' })}>
            <textarea
                name="component-data-json"
                value={text}
                onChange={(e) => onChange(e.target.value)}
                rows={8}
                spellCheck={false}
                className={textareaStyle}
            />
            {error && <span className={css({ fontSize: '11px', color: 'errorText' })}>{error}</span>}
        </div>
    );
}
