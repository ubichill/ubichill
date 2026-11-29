/** 数を打たせず見本から選ぶ欄の、1 つの見本 */
export interface Preset {
    value: number;
    label: string;
}

/** 背景がスクロールで動く速さ。遠さで選ぶ（1 が書かなかったときと同じ） */
export const BACKGROUND_PARALLAX_PRESETS: readonly Preset[] = [
    { value: 1, label: 'ワールドといっしょに動く' },
    { value: 0.5, label: '少し遠く（ゆっくり動く）' },
    { value: 0.2, label: '遠く（ほとんど動かない）' },
    { value: 0, label: '画面に固定' },
];

/** 背景の動画のつなぎ目（0 が書かなかったときと同じ） */
export const BACKGROUND_VIDEO_FADE_PRESETS: readonly Preset[] = [
    { value: 0, label: 'そのまま最初に戻る' },
    { value: 0.5, label: 'なめらかに（0.5 秒）' },
    { value: 1, label: 'なめらかに（1 秒）' },
    { value: 2, label: 'ゆっくり（2 秒）' },
];

/** 保存された値に一番近い見本の値（手で書いた中途半端な値も、選択肢のどれかに見せる）。書いていなければ fallback に一番近いもの */
export function nearestPreset(presets: readonly Preset[], value: number | undefined, fallback: number): number {
    const target = value ?? fallback;
    const first = presets[0];
    if (!first) return target;
    return presets.reduce(
        (best, preset) => (Math.abs(preset.value - target) < Math.abs(best.value - target) ? preset : best),
        first,
    ).value;
}

/** 選んだ見本を保存する値にする。書かなかったときと同じ値は書かない（YAML を短く保つ） */
export const presetToStored = (value: number, fallback: number): number | undefined =>
    value === fallback ? undefined : value;
