import { useId, useRef, useState } from 'react';
import { HudIcon } from '@/components/hud/HudIcon';
import { type AssetAccept, driveAssetRefOf, fileInputAccept } from '@/lib/worlds/worldAssets';
import { uploadWorldAsset } from '@/lib/worlds/worldAssetsApi';
import { css } from '@/styled-system/css';
import { editorButton } from '../recipes/button';
import { DrivePickerDialog } from './DrivePickerDialog';
import { inputStyle } from './inspector/shared';

/**
 * 素材（画像・動画）の欄。「アップロード」でこのサーバーに上げ、「ドライブから選ぶ」で前に上げたものを選ぶ。
 * どちらも選んだらその場で、ワールドに含める参照（`asset:<hash>.<拡張子>`）を入れる（一覧 spec.assets は定義の側で付く）。
 * 外のサイトの素材なら URL を直接入れる。accept で受け付ける種類を絞る。
 */
export function WorldAssetField({
    value,
    onChange,
    accept = 'image',
    name,
    label,
    placeholder = 'https://...',
}: {
    value: string;
    onChange: (next: string) => void;
    accept?: AssetAccept;
    name?: string;
    /** URL の欄の名前（見出しが欄と結ばれていないとき） */
    label?: string;
    placeholder?: string;
}) {
    const fileInput = useRef<HTMLInputElement>(null);
    const errorId = useId();
    const [uploading, setUploading] = useState(false);
    const [picking, setPicking] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const upload = async (file: File) => {
        setUploading(true);
        setError(null);
        try {
            onChange(driveAssetRefOf((await uploadWorldAsset(file, accept)).url));
        } catch (e) {
            setError(e instanceof Error ? e.message : '上げられませんでした');
        } finally {
            setUploading(false);
        }
    };

    return (
        <div className={css({ display: 'flex', flexDirection: 'column', gap: '1.5', w: 'full', minW: 0 })}>
            <input
                type="text"
                inputMode="url"
                name={name}
                value={value}
                onChange={(e) => onChange(e.target.value)}
                placeholder={placeholder}
                aria-label={label}
                aria-invalid={error !== null}
                aria-describedby={error ? errorId : undefined}
                className={inputStyle}
            />
            <div className={css({ display: 'flex', gap: '1.5', flexWrap: 'wrap' })}>
                <button
                    type="button"
                    className={editorButton({ intent: 'secondary', size: 'sm' })}
                    disabled={uploading}
                    onClick={() => fileInput.current?.click()}
                >
                    <HudIcon name="upload" size={14} />
                    {uploading ? 'アップロード中...' : 'アップロード'}
                </button>
                <button
                    type="button"
                    className={editorButton({ intent: 'secondary', size: 'sm' })}
                    onClick={() => {
                        setError(null);
                        setPicking(true);
                    }}
                >
                    <HudIcon name="hardDrive" size={14} />
                    ドライブから選ぶ
                </button>
            </div>
            <input
                ref={fileInput}
                type="file"
                accept={fileInputAccept(accept)}
                hidden
                onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (file) void upload(file);
                }}
            />
            {error && (
                <p id={errorId} role="alert" className={css({ fontSize: '12px', color: 'errorText' })}>
                    {error}
                </p>
            )}
            {picking && (
                <DrivePickerDialog
                    accept={accept}
                    onClose={() => setPicking(false)}
                    onPick={(file) => {
                        onChange(driveAssetRefOf(file.url));
                        setPicking(false);
                    }}
                />
            )}
        </div>
    );
}
