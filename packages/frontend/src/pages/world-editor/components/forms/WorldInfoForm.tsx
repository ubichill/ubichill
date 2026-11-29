import type { WorldDefinition } from '@ubichill/shared';
import { useState } from 'react';
import { editorAssetValue } from '@/lib/worlds/editorAssets';
import { toWorldName, WORLD_NAME_MAX_LENGTH } from '@/lib/worlds/worldName';
import { css } from '@/styled-system/css';
import { editorButton } from '../../recipes/button';
import { CameraIcon } from '../hierarchy/hierarchyIcons';
import { WorldAssetField } from '../WorldAssetField';

interface WorldInfoFormProps {
    /** 編集中の definition。親 (WorldEditorPage) が状態を持ち、ここでは直接更新する。 */
    definition: WorldDefinition;
    onChange: (next: WorldDefinition) => void;
    /** エディタの画面からサムネイルを撮り始める（コントロールパネルを閉じて、撮る枠を出す） */
    onShootThumbnail: () => void;
}

/**
 * コントロールパネルの「ワールド情報」タブの中身。
 * displayName / 名前（URL）/ description / thumbnail / capacity。版は公開のたびに自動で上がるので出さない。
 * ワールドの大きさと背景は環境の欄（EnvironmentInspector。エディタの右）で変える。
 *
 * 編集は親の definition を直接更新する（即時反映・ローカル）。サーバーへの保存は
 * 「閉じる」「Cmd/Ctrl+S」で行う。公開設定・mod 管理はそれぞれ別タブの責務。
 */
export function WorldInfoForm({ definition, onChange, onShootThumbnail }: WorldInfoFormProps) {
    const onUpdateSpec = (patch: Partial<WorldDefinition['spec']>) =>
        onChange({ ...definition, spec: { ...definition.spec, ...patch } });
    const onUpdateMetadata = (patch: Partial<WorldDefinition['metadata']>) =>
        onChange({ ...definition, metadata: { ...definition.metadata, ...patch } });
    const spec = definition.spec;

    return (
        <div className={css({ display: 'flex', flexDirection: 'column', gap: '5' })}>
            <div
                className={css({
                    display: 'grid',
                    gridTemplateColumns: { base: '1fr', md: 'minmax(0, 1fr) 280px' },
                    gap: '5',
                    alignItems: 'start',
                })}
            >
                <div className={css({ display: 'flex', flexDirection: 'column', gap: '4' })}>
                    <Field label="表示名（日本語可）" required>
                        <input
                            type="text"
                            name="world-displayName"
                            value={spec.displayName}
                            onChange={(e) => onUpdateSpec({ displayName: e.target.value })}
                            maxLength={1000}
                            placeholder="例: ぼくのワールド"
                            className={inputStyle}
                        />
                    </Field>
                    <Field label="名前（URL）" required>
                        <div className={css({ display: 'flex', alignItems: 'center', gap: '6px' })}>
                            <span className={css({ fontSize: '13px', color: 'textMuted', whiteSpace: 'nowrap' })}>
                                /@ID/
                            </span>
                            <input
                                type="text"
                                name="world-name"
                                value={definition.metadata.name}
                                onChange={(e) => onUpdateMetadata({ name: toWorldName(e.target.value) })}
                                maxLength={WORLD_NAME_MAX_LENGTH}
                                autoCapitalize="none"
                                spellCheck={false}
                                className={inputStyle}
                            />
                        </div>
                        <span className={css({ fontSize: '12px', color: 'textMuted', lineHeight: '1.5' })}>
                            英小文字・数字・- で 50 文字まで。変えると URL が変わります（以前の URL からも開けます）
                        </span>
                    </Field>
                    <Field label="説明">
                        <textarea
                            name="world-description"
                            value={spec.description ?? ''}
                            onChange={(e) => onUpdateSpec({ description: e.target.value || undefined })}
                            maxLength={1000}
                            rows={3}
                            placeholder="このワールドについての説明"
                            className={inputStyle}
                        />
                    </Field>
                </div>
                <ThumbnailPicker
                    url={spec.thumbnail}
                    onChange={(thumbnail) => onUpdateSpec({ thumbnail })}
                    onShoot={onShootThumbnail}
                />
            </div>

            <div className={css({ display: 'flex', flexDirection: 'column', gap: '4' })}>
                <div className={css({ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '4' })}>
                    <Field label="標準キャパシティ">
                        <input
                            type="number"
                            min={1}
                            name="world-capacity-default"
                            value={spec.capacity.default}
                            onChange={(e) =>
                                onUpdateSpec({
                                    capacity: {
                                        ...spec.capacity,
                                        default: Number.parseInt(e.target.value, 10) || 1,
                                    },
                                })
                            }
                            className={inputStyle}
                        />
                    </Field>
                    <Field label="最大キャパシティ">
                        <input
                            type="number"
                            min={1}
                            name="world-capacity-max"
                            value={spec.capacity.max}
                            onChange={(e) =>
                                onUpdateSpec({
                                    capacity: {
                                        ...spec.capacity,
                                        max: Number.parseInt(e.target.value, 10) || 1,
                                    },
                                })
                            }
                            className={inputStyle}
                        />
                    </Field>
                </div>
            </div>
        </div>
    );
}

const inputStyle = css({
    width: '100%',
    padding: '8px 12px',
    borderRadius: '8px',
    border: '1px solid',
    borderColor: 'border',
    bg: 'background',
    color: 'text',
    fontSize: '14px',
    outline: 'none',
    _focus: { borderColor: 'primary' },
    _placeholder: { color: 'textSubtle' },
});

function Field({ label, required, children }: { label: string; required?: boolean; children: React.ReactNode }) {
    return (
        <div className={css({ display: 'flex', flexDirection: 'column', gap: '6px' })}>
            <span className={css({ fontSize: '13px', fontWeight: '600', color: 'text' })}>
                {label}
                {required && <span className={css({ color: 'errorText', ml: '4px' })}>*</span>}
            </span>
            {children}
        </div>
    );
}

/**
 * 右上のサムネイル。エディタの画面から撮るか、画像を押して、画像を上げる・ドライブから選ぶ・URL を入れるで替えられる
 * （空にすると外れる）。公開に必要で、一覧とポータルに出る。
 */
function ThumbnailPicker({
    url,
    onChange,
    onShoot,
}: {
    url: string | undefined;
    onChange: (url: string | undefined) => void;
    onShoot: () => void;
}) {
    const [editing, setEditing] = useState(false);
    const [failedUrl, setFailedUrl] = useState<string | null>(null);
    const showImage = !!url && failedUrl !== url;
    return (
        <div className={css({ display: 'flex', flexDirection: 'column', gap: '2' })}>
            <button
                type="button"
                onClick={() => setEditing(true)}
                title="サムネイルを変更"
                aria-label="サムネイルを変更"
                className={css({
                    aspectRatio: '16 / 9',
                    width: '100%',
                    padding: 0,
                    borderRadius: '8px',
                    border: '1px solid',
                    borderColor: editing ? 'primary' : 'border',
                    bg: 'surface',
                    overflow: 'hidden',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '2',
                    color: 'textSubtle',
                    fontSize: '12px',
                    cursor: 'pointer',
                    transition: 'border-color 0.15s',
                    _hover: { borderColor: 'primary' },
                })}
            >
                {showImage ? (
                    <img
                        src={editorAssetValue(url)}
                        alt=""
                        onError={() => setFailedUrl(url)}
                        className={css({ width: '100%', height: '100%', objectFit: 'cover' })}
                    />
                ) : (
                    <>
                        <ImageIcon />
                        {url ? '画像を読み込めません' : 'サムネイル（公開に必要）'}
                    </>
                )}
            </button>
            <button type="button" onClick={onShoot} className={editorButton({ intent: 'secondary', size: 'md' })}>
                <CameraIcon />
                画面から撮る
            </button>
            {editing && (
                <WorldAssetField
                    accept="image"
                    name="world-thumbnail"
                    label="サムネイルの URL"
                    value={url ?? ''}
                    onChange={(next) => onChange(next.trim() || undefined)}
                />
            )}
        </div>
    );
}

function ImageIcon() {
    return (
        <svg
            width="32"
            height="32"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            aria-hidden="true"
        >
            <rect x="3" y="4" width="18" height="16" rx="2" />
            <circle cx="9" cy="10" r="2" />
            <path d="M21 16l-5-5-9 9" />
        </svg>
    );
}
