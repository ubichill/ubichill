import type { OwnedWorld } from '@/lib/profile/profileApi';
import { css } from '@/styled-system/css';

/** 同じ表示名・サムネイル・更新時刻でも、URL の名前で区別できる。 */
export function WorldEditInfo({ world }: { world: OwnedWorld }) {
    return (
        <span className={info}>
            {world.draftName && <span>下書き「{world.draftName}」</span>}
            {world.updatedAt && (
                <time dateTime={world.updatedAt}>
                    {new Date(world.updatedAt).toLocaleString('ja-JP', { dateStyle: 'short', timeStyle: 'short' })} 更新
                </time>
            )}
            <span>{world.sharePath ?? world.id}</span>
        </span>
    );
}

const info = css({
    display: 'flex',
    flexWrap: 'wrap',
    gap: '0 10px',
    color: 'textMuted',
    fontSize: '12px',
    fontWeight: '400',
    overflowWrap: 'anywhere',
    lineHeight: '1.6',
});
