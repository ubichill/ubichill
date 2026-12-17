import { defineConfig } from '@pandacss/dev';
// テーマの色の既定と、コントラストを確かめる文字の色は shared が持つ（管理者の色の検査と同じ値にする）
import { DEFAULT_THEME_PRIMARY, THEME_TEXT_ON_PRIMARY } from '../shared/src/server/themeColor';

export default defineConfig({
    // Whether to use css reset
    preflight: true,

    // Where to look for your css declarations
    include: ["./src/**/*.{js,jsx,ts,tsx}"],

    // Files to exclude
    exclude: [
        '**/node_modules/**',
        '**/styled-system/**',
        '**/.next/**',
    ],

    // Useful for theme customization
    theme: {
        extend: {
            keyframes: {
                spin: {
                    '0%': { transform: 'rotate(0deg)' },
                    '100%': { transform: 'rotate(360deg)' },
                },
                progress: {
                    '0%': { transform: 'translateX(-100%)' },
                    '100%': { transform: 'translateX(200%)' },
                },
                // 部屋へのポータルの残り時間の輪（pathLength=100 の円を減らしていく）
                portalCountdown: {
                    '0%': { strokeDashoffset: '0' },
                    '100%': { strokeDashoffset: '100' },
                },
                // core:image の動き（秒は world/CoreImageSurface.tsx の MOTION_PERIOD）。alternate で往復させる
                ubiSway: {
                    '0%': { transform: 'rotate(-1.4deg)' },
                    '100%': { transform: 'rotate(1.4deg)' },
                },
                ubiFloat: {
                    '0%': { transform: 'translateY(0)' },
                    '100%': { transform: 'translateY(-7px)' },
                },
                ubiBreathe: {
                    '0%': { transform: 'scale(1)' },
                    '100%': { transform: 'scale(1.025)' },
                },
                ubiFlicker: {
                    '0%': { opacity: '1', filter: 'brightness(1)' },
                    '18%': { opacity: '0.9', filter: 'brightness(0.94)' },
                    '33%': { opacity: '0.97', filter: 'brightness(1.04)' },
                    '52%': { opacity: '0.86', filter: 'brightness(0.92)' },
                    '71%': { opacity: '1', filter: 'brightness(1.06)' },
                    '86%': { opacity: '0.93', filter: 'brightness(0.97)' },
                    '100%': { opacity: '1', filter: 'brightness(1)' },
                },
            },
            tokens: {
                shadows: {
                    card: { value: '0 8px 24px rgba(27, 42, 68, 0.08)' },
                    // ワールドエディタ: sizeless chip 用
                    selectionRing: { value: '0 0 0 2px {colors.primary}' },
                    chipDrop: { value: '0 1px 4px rgba(0, 0, 0, 0.3)' },
                    drawerLeft: { value: '4px 0 16px rgba(0, 0, 0, 0.2)' },
                    drawerRight: { value: '-4px 0 16px rgba(0, 0, 0, 0.2)' },
                    toast: { value: '0 4px 12px rgba(0, 0, 0, 0.2)' },
                    modal: { value: '0 20px 60px rgba(0, 0, 0, 0.35)' },
                },
                colors: {
                    // メインカラー（ダークネイビー - ボタンやアクセントに使用）
                    primary: { value: DEFAULT_THEME_PRIMARY },
                    primaryHighlight: { value: '#4780e0' },
                    
                    // セカンダリカラー（ベージュ系 - カード背景などに使用）
                    secondary: { value: '#d4c4ab' },
                    
                    // 背景色（全体の背景）
                    background: { value: '#faf6f0' },
                    
                    // サーフェス（カードやパネルの背景）
                    surface: { value: '#f5ecdf' },
                    surfaceHover: { value: '#ede4d6' },
                    surfaceAccent: { value: '#e6d7c4' },
                    
                    // テキスト色
                    text: { value: '#1b2a44' },
                    textMuted: { value: '#56627a' },
                    textSubtle: { value: '#70624f' },
                    textOnPrimary: { value: THEME_TEXT_ON_PRIMARY },
                    
                    // ボーダー
                    border: { value: '#cebca2' },
                    borderStrong: { value: '#b0a48e' },
                    
                    // ボタンホバー/アクティブ
                    primaryHover: { value: '#1e3155' },
                    primaryActive: { value: '#263d68' },
                    
                    // 純色
                    white: { value: '#ffffff' },

                    // ステータス色
                    success: { value: '#8ad29b' },
                    warning: { value: '#f1c86c' },
                    error: { value: '#c0392b' },
                    errorLight: { value: '#ff8f8f' },
                    errorBg: { value: '#f9e4e1' },
                    errorText: { value: '#922b21' },
                    successBg: { value: '#e4f5ec' },
                    successText: { value: '#1e7e46' },
                    info: { value: '#9ea7bd' },

                    // プライマリ・エラー 半透明（フォーカスリング、スクロールバーなど）
                    primarySubtle: { value: 'rgba(27, 42, 68, 0.15)' },
                    errorSubtle: { value: 'rgba(192, 57, 43, 0.15)' },

                    // ワールドエディタの選択 UI 用
                    selectionDashed: { value: 'rgba(27, 42, 68, 0.5)' }, // 未選択時の点線アウトライン
                    chipBg: { value: 'rgba(27, 42, 68, 0.5)' }, // sizeless chip の通常色
                    chipBgActive: { value: 'rgba(27, 42, 68, 0.8)' }, // sizeless chip の選択時
                    chipLabelBg: { value: 'rgba(27, 42, 68, 0.7)' }, // kind ラベルの非選択時背景

                    // 部品の種類（見た目・スクリプト・データ）の印の色。エディタの一覧とヒエラルキーで使う
                    partVisual: { value: '#3d72c4' },
                    partScript: { value: '#c06a1f' },
                    partData: { value: '#2c8a6e' },

                    // ガラス効果（半透明白）
                    glassBg: { value: 'rgba(255, 255, 255, 0.72)' },

                    // HUD オーバーレイ UI（ワールド上に重なるダークグラス UI）
                    hudBg: { value: 'rgba(0, 0, 0, 0.55)' },
                    hudBgHover: { value: 'rgba(0, 0, 0, 0.70)' },
                    hudPanel: { value: 'rgba(15, 15, 20, 0.88)' },
                    hudBorder: { value: 'rgba(255, 255, 255, 0.10)' },
                    hudDivider: { value: 'rgba(255, 255, 255, 0.08)' },
                    hudText: { value: 'rgba(255, 255, 255, 0.90)' },
                    hudTextMuted: { value: 'rgba(255, 255, 255, 0.65)' },
                    hudTextSubtle: { value: 'rgba(255, 255, 255, 0.55)' },
                    hudTextBody: { value: 'rgba(255, 255, 255, 0.85)' },
                    hudTextAction: { value: 'rgba(255, 255, 255, 0.80)' },
                    hudScrollThumb: { value: 'rgba(255, 255, 255, 0.15)' },
                    hudActionHover: { value: 'rgba(255, 255, 255, 0.08)' },
                    hudAvatar: { value: 'rgba(99, 102, 241, 0.70)' },
                    hudStatusOn: { value: '#40c057' },
                    hudStatusOff: { value: '#fa5252' },
                    hudActive: { value: 'rgba(255, 255, 255, 0.15)' },
                    hudBackdrop: { value: 'rgba(0, 0, 0, 0.6)' },
                    // ランチパッドの現在地バナー（サムネイルの上に文字を載せる影）
                    bannerShade: { value: 'rgba(27, 42, 68, 0.85)' },

                    // フェディバースのログインのロゴ（各プロジェクトのブランドの色）
                    brandMastodon: { value: '#6364ff' },
                    brandMisskey: { value: '#86b300' },
                },
                fonts: {
                    body: { value: 'var(--font-inter), system-ui, sans-serif' },
                    mono: { value: 'Menlo, monospace' },
                },
            },
            semanticTokens: {
                colors: {
                    fg: {
                        DEFAULT: { value: '{colors.text}' },
                        muted: { value: '{colors.textMuted}' },
                    },
                    bg: {
                        DEFAULT: { value: '{colors.background}' },
                        surface: { value: '{colors.surface}' },
                    },
                },
            },
        },
    },

    // The output directory for your css system
    outdir: 'styled-system',

    // React framework specifically
    jsxFramework: 'react',
});
