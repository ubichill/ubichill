/** ペン置き場の見た目。panel は明るい板、blend は板を描かず下の絵（机など）を置き場にする。 */
export const TRAY_LOOKS = ['panel', 'blend'] as const;
export type TrayLook = (typeof TRAY_LOOKS)[number];

type Style = Record<string, string | number>;

export interface TrayLookStyles {
    panel: Style;
    /** 太さのボタンの並び（置き場の横か下） */
    thicknessRow: Style;
    thicknessButton: Style;
    dot: string;
}

const PANEL: TrayLookStyles = {
    panel: {
        backgroundColor: 'rgba(245,245,247,0.92)',
        borderRadius: '12px',
        boxShadow: 'inset 0 1px 2px rgba(0,0,0,0.06), 0 2px 8px rgba(0,0,0,0.08)',
        border: '1px solid rgba(0,0,0,0.08)',
    },
    thicknessRow: { top: '0', left: '100%', marginLeft: '16px', flexDirection: 'column', gap: '8px' },
    thicknessButton: {
        width: '40px',
        height: '40px',
        border: '1px solid rgba(0,0,0,0.1)',
        backgroundColor: 'white',
        boxShadow: '0 2px 4px rgba(0,0,0,0.1)',
    },
    dot: '#1a1a1a',
};

// 暗い景色の上で目立ちすぎない、灯りに照らされたような淡い色。押せる範囲は panel と同じ
const BLEND: TrayLookStyles = {
    panel: { backgroundColor: 'transparent', border: 'none', borderRadius: '8px' },
    thicknessRow: { top: '100%', left: '50%', transform: 'translateX(-50%)', marginTop: '10px', gap: '10px' },
    thicknessButton: {
        width: '28px',
        height: '28px',
        border: '1px solid rgba(255,236,210,0.28)',
        backgroundColor: 'rgba(255,236,210,0.08)',
    },
    dot: 'rgba(255,236,210,0.85)',
};

/** 知らない値（新しい版で足した見た目など）は panel にする。 */
export function trayLook(value: unknown): TrayLookStyles {
    return value === 'blend' ? BLEND : PANEL;
}
