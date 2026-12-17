import type React from 'react';

type IconProps = { size: number | string; strokeWidth?: number };

const Icon: React.FC<IconProps & { children: React.ReactNode }> = ({ size, strokeWidth = 2, children }) => (
    <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        width={size}
        height={size}
        fill="none"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
    >
        {children}
    </svg>
);

export const WarpIcon: React.FC<IconProps> = (props) => (
    <Icon {...props}>
        <circle cx="12" cy="12" r="3" />
        <path d="M12 2v4M12 18v4M2 12h4M18 12h4" />
    </Icon>
);

/** リミックス: 鉛筆（コピーを編集する） */
export const RemixIcon: React.FC<IconProps> = (props) => (
    <Icon {...props}>
        <path d="M12 20h9" />
        <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z" />
    </Icon>
);

export const SwitchIcon: React.FC<IconProps> = (props) => (
    <Icon {...props}>
        <rect x="2" y="6" width="20" height="12" rx="6" />
        <circle cx="16" cy="12" r="3" />
    </Icon>
);

export const PortalIcon: React.FC<IconProps> = (props) => (
    <Icon {...props}>
        <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />
        <path d="m10 17 5-5-5-5" />
        <path d="M15 12H3" />
    </Icon>
);

/** フィード（データの部品。並んだ行） */
export const FeedIcon: React.FC<IconProps> = (props) => (
    <Icon {...props}>
        <path d="M4 6h16M4 12h16M4 18h10" />
    </Icon>
);

/** 人数（にぎわっているインスタンスの人数に出す） */
export const PeopleIcon: React.FC<IconProps> = (props) => (
    <Icon {...props}>
        <circle cx="9" cy="8" r="3.2" />
        <path d="M3.5 19c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5" />
        <circle cx="17" cy="9" r="2.4" />
        <path d="M16.2 14.2c2.3.2 3.8 1.8 4.3 4.3" />
    </Icon>
);

export const LockIcon: React.FC<IconProps> = (props) => (
    <Icon {...props}>
        <rect x="4" y="11" width="16" height="10" rx="2" />
        <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </Icon>
);

export const CloseIcon: React.FC<IconProps> = (props) => (
    <Icon {...props}>
        <path d="M18 6 6 18M6 6l12 12" />
    </Icon>
);
