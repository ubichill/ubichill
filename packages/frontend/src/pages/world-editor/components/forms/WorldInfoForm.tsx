import type { WorldDefinition } from '@ubichill/shared';
import { useState } from 'react';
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
 * displayName / 名前（URL）/ description / thumbnail / capacity / worldSize / 背景色。版は公開のたびに自動で上がるので出さない。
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
    const env = spec.environment ?? {
        backgroundColor: '#F0F8FF',
        worldSize: { width: 2000, height: 1500 },
    };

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
                <div className={css({ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '4' })}>
                    <Field label="ワールド幅">
                        <input
                            type="number"
                            min={100}
                            name="world-size-width"
                            value={env.worldSize?.width ?? 2000}
                            onChange={(e) =>
                                onUpdateSpec({
                                    environment: {
                                        ...env,
                                        worldSize: {
                                            ...(env.worldSize ?? { width: 2000, height: 1500 }),
                                            width: Number.parseInt(e.target.value, 10) || 100,
                                        },
                                    },
                                })
                            }
                            className={inputStyle}
                        />
                    </Field>
                    <Field label="ワールド高さ">
                        <input
                            type="number"
                            min={100}
                            name="world-size-height"
                            value={env.worldSize?.height ?? 1500}
                            onChange={(e) =>
                                onUpdateSpec({
                                    environment: {
                                        ...env,
                                        worldSize: {
                                            ...(env.worldSize ?? { width: 2000, height: 1500 }),
                                            height: Number.parseInt(e.target.value, 10) || 100,
                                        },
                                    },
                                })
                            }
                            className={inputStyle}
                        />
                    </Field>
                </div>
                <Field label="背景色">
                    <div className={css({ display: 'flex', gap: '8px', alignItems: 'center' })}>
                        <input
                            type="color"
                            name="world-bgColor-picker"
                            value={env.backgroundColor ?? '#F0F8FF'}
                            onChange={(e) =>
                                onUpdateSpec({
                                    environment: { ...env, backgroundColor: e.target.value.toUpperCase() },
                                })
                            }
                            className={css({
                                width: '48px',
                                height: '36px',
                                borderRadius: '8px',
                                border: '1px solid',
                                borderColor: 'border',
                                cursor: 'pointer',
                            })}
                        />
                        <input
                            type="text"
                            name="world-bgColor"
                            value={env.backgroundColor ?? '#F0F8FF'}
                            onChange={(e) => onUpdateSpec({ environment: { ...env, backgroundColor: e.target.value } })}
                            pattern="^#[0-9A-Fa-f]{6}$"
                            className={inputStyle}
                        />
                    </div>
                </Field>
                <Field label="背景の画像">
                    <WorldAssetField
                        accept="image"
                        name="world-bgImage"
                        label="背景の画像の URL"
                        value={env.backgroundImage ?? ''}
                        onChange={(next) =>
                            onUpdateSpec({ environment: { ...env, backgroundImage: next.trim() || undefined } })
                        }
                    />
                    {env.backgroundImage && (
                        <select
                            name="world-bgImageFit"
                            aria-label="背景の画像の敷き方"
                            value={env.backgroundImageFit ?? 'cover'}
                            onChange={(e) =>
                                onUpdateSpec({
                                    environment: {
                                        ...env,
                                        backgroundImageFit: e.target.value === 'tile' ? 'tile' : 'cover',
                                    },
                                })
                            }
                            className={inputStyle}
                        >
                            <option value="cover">ワールドいっぱいに広げる</option>
                            <option value="tile">元の大きさで並べる</option>
                        </select>
                    )}
                </Field>
                <Field label="背景の動画">
                    <input
                        type="url"
                        name="world-bgVideo"
                        aria-label="背景の動画の URL"
                        placeholder="https://…（MP4・WebM。音なしでくり返す）"
                        value={env.backgroundVideo ?? ''}
                        onChange={(e) =>
                            onUpdateSpec({
                                environment: { ...env, backgroundVideo: e.target.value.trim() || undefined },
                            })
                        }
                        className={inputStyle}
                    />
                </Field>
                {(env.backgroundImage || env.backgroundVideo) && (
                    <Field label="背景の動き">
                        <select
                            name="world-bgParallax"
                            aria-label="スクロールしたときの背景の動き"
                            value={String(backgroundParallaxPreset(env.backgroundParallax))}
                            onChange={(e) => {
                                const value = Number(e.target.value);
                                onUpdateSpec({
                                    environment: { ...env, backgroundParallax: value === 1 ? undefined : value },
                                });
                            }}
                            className={inputStyle}
                        >
                            {BACKGROUND_PARALLAX_PRESETS.map((preset) => (
                                <option key={preset.value} value={preset.value}>
                                    {preset.label}
                                </option>
                            ))}
                        </select>
                    </Field>
                )}
            </div>
        </div>
    );
}

/** 背景の視差の見本。数を打たせず、遠さで選ぶ。 */
const BACKGROUND_PARALLAX_PRESETS = [
    { value: 1, label: 'ワールドといっしょに動く' },
    { value: 0.5, label: '少し遠く（ゆっくり動く）' },
    { value: 0.2, label: '遠く（ほとんど動かない）' },
    { value: 0, label: '画面に固定' },
] as const;

/** 保存された値に一番近い見本（手で書いた中途半端な値も選択肢のどれかに見せる）。 */
function backgroundParallaxPreset(value: number | undefined): number {
    const target = value ?? 1;
    return BACKGROUND_PARALLAX_PRESETS.reduce((best, preset) =>
        Math.abs(preset.value - target) < Math.abs(best.value - target) ? preset : best,
    ).value;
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
                        src={url}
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
