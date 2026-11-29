import type { WorldEnvironment } from '@ubichill/shared';
import { css } from '@/styled-system/css';
import {
    BACKGROUND_PARALLAX_PRESETS,
    BACKGROUND_VIDEO_FADE_PRESETS,
    nearestPreset,
    type Preset,
    presetToStored,
} from '../../lib/environmentPresets';
import { WorldAssetField } from '../WorldAssetField';
import { ColorInput, NumberInput, Section } from './primitives';
import { inputStyle } from './shared';

/** 環境を書いていないワールドの値（欄に出す値と、足すときの土台） */
export const DEFAULT_ENVIRONMENT: WorldEnvironment = {
    backgroundColor: '#F0F8FF',
    worldSize: { width: 2000, height: 1500 },
};
const MIN_WORLD_EDGE = 100;

/**
 * 環境（ワールドの大きさと背景）の欄。何も選んでいないときと、ヒエラルキーの「環境」を押したときに右に出す。
 * 置いた物と同じく、変えたらその場でプレビューに出る。
 */
export function EnvironmentInspector({
    environment,
    onPatch,
}: {
    environment: WorldEnvironment | undefined;
    /**
     * 変えた項目だけを渡す（受け取る側が今の値に重ねる）。上げ終わるのを待つ欄（動画のアップロード）が、
     * 待っている間に変えたほかの項目を、上げ始めたときの値で上書きしないようにする。
     */
    onPatch: (patch: Partial<WorldEnvironment>) => void;
}) {
    const env = environment ?? DEFAULT_ENVIRONMENT;
    const size = env.worldSize ?? DEFAULT_ENVIRONMENT.worldSize;
    const update = onPatch;
    return (
        <div className={panel}>
            <div className={title}>環境</div>
            <Section label="ワールドの大きさ">
                <div className={css({ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '2' })}>
                    <SizeField
                        label="幅"
                        name="world-size-width"
                        value={size.width}
                        onChange={(width) => update({ worldSize: { ...size, width } })}
                    />
                    <SizeField
                        label="高さ"
                        name="world-size-height"
                        value={size.height}
                        onChange={(height) => update({ worldSize: { ...size, height } })}
                    />
                </div>
            </Section>
            <Section label="背景色">
                <ColorInput
                    name="world-bgColor"
                    value={env.backgroundColor}
                    onChange={(backgroundColor) => update({ backgroundColor })}
                />
            </Section>
            <Section label="背景の画像">
                <WorldAssetField
                    accept="image"
                    name="world-bgImage"
                    label="背景の画像の URL"
                    value={env.backgroundImage ?? ''}
                    onChange={(next) => update({ backgroundImage: next.trim() || undefined })}
                />
                {env.backgroundImage && (
                    <select
                        name="world-bgImageFit"
                        aria-label="背景の画像の敷き方"
                        value={env.backgroundImageFit ?? 'cover'}
                        onChange={(e) => update({ backgroundImageFit: e.target.value === 'tile' ? 'tile' : 'cover' })}
                        className={inputStyle}
                    >
                        <option value="cover">ワールドいっぱいに広げる</option>
                        <option value="tile">元の大きさで並べる</option>
                    </select>
                )}
            </Section>
            <Section label="背景の動画">
                <WorldAssetField
                    accept="video"
                    name="world-bgVideo"
                    label="背景の動画の URL"
                    value={env.backgroundVideo ?? ''}
                    onChange={(next) => {
                        const backgroundVideo = next.trim() || undefined;
                        // 動画を外したら、つなぎ目の秒数も残さない
                        update(
                            backgroundVideo ? { backgroundVideo } : { backgroundVideo, backgroundVideoFade: undefined },
                        );
                    }}
                />
                {env.backgroundVideo && (
                    <PresetSelect
                        name="world-bgVideoFade"
                        label="最後から最初に戻るときのつなぎ目"
                        presets={BACKGROUND_VIDEO_FADE_PRESETS}
                        value={env.backgroundVideoFade}
                        fallback={0}
                        onChange={(backgroundVideoFade) => update({ backgroundVideoFade })}
                    />
                )}
            </Section>
            {(env.backgroundImage || env.backgroundVideo) && (
                <Section label="背景の動き">
                    <PresetSelect
                        name="world-bgParallax"
                        label="スクロールしたときの背景の動き"
                        presets={BACKGROUND_PARALLAX_PRESETS}
                        value={env.backgroundParallax}
                        fallback={1}
                        onChange={(backgroundParallax) => update({ backgroundParallax })}
                    />
                </Section>
            )}
        </div>
    );
}

function SizeField({
    label,
    name,
    value,
    onChange,
}: {
    label: string;
    name: string;
    value: number;
    onChange: (v: number) => void;
}) {
    return (
        // biome-ignore lint/a11y/noLabelWithoutControl: NumberInput が input を内包している
        <label className={css({ display: 'flex', flexDirection: 'column', gap: '1' })}>
            <span className={css({ fontSize: '11px', color: 'textMuted' })}>{label}</span>
            <NumberInput name={name} value={value} min={MIN_WORLD_EDGE} onChange={onChange} className={inputStyle} />
        </label>
    );
}

function PresetSelect({
    name,
    label,
    presets,
    value,
    fallback,
    onChange,
}: {
    name: string;
    label: string;
    presets: readonly Preset[];
    value: number | undefined;
    fallback: number;
    onChange: (stored: number | undefined) => void;
}) {
    return (
        <select
            name={name}
            aria-label={label}
            value={String(nearestPreset(presets, value, fallback))}
            onChange={(e) => onChange(presetToStored(Number(e.target.value), fallback))}
            className={inputStyle}
        >
            {presets.map((preset) => (
                <option key={preset.value} value={preset.value}>
                    {preset.label}
                </option>
            ))}
        </select>
    );
}

const panel = css({ bg: 'surface', borderRadius: '12px', p: '4', display: 'flex', flexDirection: 'column', gap: '4' });
const title = css({ fontSize: '14px', fontWeight: '600', color: 'text', padding: '4px 0' });
