import { CORE_COMPONENT_TYPES } from '@ubichill/core-components';
import type { ComponentCategory } from '@ubichill/shared';
import type React from 'react';
import { PreviewImage } from '@/components/mods/PreviewImage';
import { cva } from '@/styled-system/css';
import { FeedIcon, PortalIcon, RemixIcon, SwitchIcon, WarpIcon } from '@/world/partIcons';
import type { AvailableEntityKind } from '../lib/entityKinds';

type IconProps = { size: number };

const Svg: React.FC<IconProps & { children: React.ReactNode }> = ({ size, children }) => (
    <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        width={size}
        height={size}
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
    >
        {children}
    </svg>
);

/** 見た目（画像・図形）の種類の絵。thumbnail の無い mod の見た目の部品に出す */
const VisualIcon: React.FC<IconProps> = ({ size }) => (
    <Svg size={size}>
        <circle cx="8" cy="8" r="4" />
        <rect x="12" y="12" width="8" height="8" rx="1.5" />
        <path d="M4 20l4-6 4 6z" />
    </Svg>
);

/** スクリプト（押すと動く）の種類の絵 */
const ScriptIcon: React.FC<IconProps> = ({ size }) => (
    <Svg size={size}>
        <path d="M13 2 4 14h7l-1 8 9-12h-7z" />
    </Svg>
);

/** データ（描かずに読まれる）の種類の絵 */
const DataIcon: React.FC<IconProps> = ({ size }) => (
    <Svg size={size}>
        <ellipse cx="12" cy="5" rx="8" ry="3" />
        <path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5" />
        <path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3" />
    </Svg>
);

/** 種類の分からない部品（読み込めない mod・この版が知らない本体の部品） */
const UnknownIcon: React.FC<IconProps> = ({ size }) => (
    <Svg size={size}>
        <rect x="4" y="4" width="16" height="16" rx="3" strokeDasharray="3 3" />
    </Svg>
);

const ImageIcon: React.FC<IconProps> = ({ size }) => (
    <Svg size={size}>
        <rect x="3" y="4" width="18" height="16" rx="2" />
        <circle cx="9" cy="10" r="2" />
        <path d="m21 16-5-5-9 9" />
    </Svg>
);

const TextIcon: React.FC<IconProps> = ({ size }) => (
    <Svg size={size}>
        <path d="M5 6V4h14v2M12 4v16M9 20h6" />
    </Svg>
);

const UiIcon: React.FC<IconProps> = ({ size }) => (
    <Svg size={size}>
        <rect x="3" y="6" width="18" height="12" rx="4" />
        <path d="M8 12h8" />
    </Svg>
);

const VideoIcon: React.FC<IconProps> = ({ size }) => (
    <Svg size={size}>
        <rect x="2" y="5" width="20" height="14" rx="2" />
        <path d="m10 9 5 3-5 3z" />
    </Svg>
);

const SpawnIcon: React.FC<IconProps> = ({ size }) => (
    <Svg size={size}>
        <path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z" />
        <circle cx="12" cy="10" r="2.5" />
    </Svg>
);

const ColliderIcon: React.FC<IconProps> = ({ size }) => (
    <Svg size={size}>
        <rect x="4" y="4" width="16" height="16" rx="1" strokeDasharray="4 3" />
        <path d="M9 12h6M12 9v6" />
    </Svg>
);

/** 本体の部品の絵（部品ごとに 1 つ）。この版が知らない本体の部品は種類の絵になる */
const CORE_PART_ICONS: Readonly<Record<string, React.FC<IconProps>>> = {
    [CORE_COMPONENT_TYPES.image]: ImageIcon,
    [CORE_COMPONENT_TYPES.text]: TextIcon,
    [CORE_COMPONENT_TYPES.ui]: UiIcon,
    [CORE_COMPONENT_TYPES.video]: VideoIcon,
    [CORE_COMPONENT_TYPES.portal]: PortalIcon,
    [CORE_COMPONENT_TYPES.warp]: WarpIcon,
    [CORE_COMPONENT_TYPES.switch]: SwitchIcon,
    [CORE_COMPONENT_TYPES.remix]: RemixIcon,
    [CORE_COMPONENT_TYPES.spawn]: SpawnIcon,
    [CORE_COMPONENT_TYPES.feed]: FeedIcon,
    [CORE_COMPONENT_TYPES.collider]: ColliderIcon,
};

const CATEGORY_ICONS: Readonly<Record<ComponentCategory, React.FC<IconProps>>> = {
    visual: VisualIcon,
    script: ScriptIcon,
    data: DataIcon,
};

const tint = cva({
    base: { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
    variants: {
        category: {
            visual: { color: 'partVisual' },
            script: { color: 'partScript' },
            data: { color: 'partData' },
            unknown: { color: 'textSubtle' },
        },
    },
});

/**
 * 部品の絵。本体の部品は部品ごとの絵、mod の部品（thumbnail の無いもの）は種類の絵を、種類の色で出す。
 * 種類が分からなければ点線の四角。
 */
export function PartIcon({
    type,
    category,
    size = 20,
}: {
    type: string;
    category: ComponentCategory | null;
    size?: number;
}) {
    const Icon = CORE_PART_ICONS[type] ?? (category ? CATEGORY_ICONS[category] : UnknownIcon);
    return (
        <span className={tint({ category: category ?? 'unknown' })}>
            <Icon size={size} />
        </span>
    );
}

/** 一覧に出す部品の見た目。mod が付けた画像があればそれ、無ければ {@link PartIcon} */
export function KindThumb({ kind, size = 20 }: { kind: AvailableEntityKind; size?: number }) {
    return (
        <PreviewImage
            source={kind.thumbnail}
            alt=""
            fallback={<PartIcon type={kind.kind} category={kind.category} size={size} />}
        />
    );
}
