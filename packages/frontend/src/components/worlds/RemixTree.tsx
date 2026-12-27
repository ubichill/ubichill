import type { RemixBranch } from '@ubichill/shared';
import type { ReactNode } from 'react';
import type { OwnedWorld } from '@/lib/profile/profileApi';
import { remixGroups, remixSourceLabel } from '@/lib/worlds/remix';
import { css, cva } from '@/styled-system/css';

/** 他の作者のワールドや、すでに削除した親は見出しだけにする。 */
export function RemixTree({
    worlds,
    renderWorld,
}: {
    worlds: readonly OwnedWorld[];
    renderWorld: (world: OwnedWorld) => ReactNode;
}) {
    const branches = (items: RemixBranch<OwnedWorld>[], nested: boolean): ReactNode => (
        <ul className={list({ nested })}>
            {items.map(({ world, children }) => (
                <li key={world.id} className={branch({ nested })}>
                    {renderWorld(world)}
                    {children.length > 0 && branches(children, true)}
                </li>
            ))}
        </ul>
    );

    return (
        <div className={css({ display: 'flex', flexDir: 'column', gap: '3' })}>
            {remixGroups(worlds).map(({ source, roots }) => (
                <div key={roots[0]?.world.id}>
                    {source && (
                        <div className={heading}>
                            <span className={label}>リミックス元</span>
                            <strong>{source.displayName}</strong>
                            <span className={address}>{remixSourceLabel(source)}</span>
                        </div>
                    )}
                    {branches(roots, !!source)}
                </div>
            ))}
        </div>
    );
}

const heading = css({
    display: 'flex',
    alignItems: 'center',
    flexWrap: 'wrap',
    columnGap: '2',
    rowGap: '1',
    fontSize: '14px',
    color: 'text',
    overflowWrap: 'anywhere',
});
const label = css({ color: 'textMuted', fontSize: '12px', fontWeight: '600' });
const address = css({
    fontSize: '12px',
    color: 'textMuted',
    minW: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
});
const list = cva({
    base: { listStyle: 'none', p: 0, m: 0 },
    variants: { nested: { true: { ml: { base: '1', md: '3' } } } },
});
const branch = cva({
    variants: {
        nested: {
            true: {
                position: 'relative',
                pl: { base: '3', md: '5' },
                pt: '3',
                _before: {
                    content: '""',
                    position: 'absolute',
                    left: 0,
                    top: 0,
                    bottom: 0,
                    borderLeft: '2px solid',
                    borderColor: 'border',
                },
                _last: { _before: { h: '40px' } },
                _after: {
                    content: '""',
                    position: 'absolute',
                    left: 0,
                    top: '38px',
                    w: { base: '3', md: '5' },
                    borderTop: '2px solid',
                    borderColor: 'border',
                },
            },
        },
    },
});
