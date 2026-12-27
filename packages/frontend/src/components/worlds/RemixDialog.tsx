import type { RemixSource } from '@ubichill/shared';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { HudIcon } from '@/components/hud/HudIcon';
import { Dialog } from '@/components/ui/Dialog';
import { fetchMyWorlds, type OwnedWorld } from '@/lib/profile/profileApi';
import { remixChoices, remixSourceLabel } from '@/lib/worlds/remix';
import { worldCopyPath, worldEditPath } from '@/lib/worlds/worldRef';
import { css, cva } from '@/styled-system/css';
import { WorldEditInfo } from './WorldEditInfo';

export function RemixDialog({
    source,
    leaving,
    onChoose,
}: {
    source: RemixSource;
    leaving: boolean;
    onChoose: (path: string | null) => void;
}) {
    const [data, setData] = useState<Awaited<ReturnType<typeof fetchMyWorlds>> | null>(null);
    const [error, setError] = useState(false);
    useEffect(() => {
        if (error) return;
        const ctrl = new AbortController();
        fetchMyWorlds(ctrl.signal).then(
            (result) => {
                if (!ctrl.signal.aborted) setData(result);
            },
            () => {
                if (!ctrl.signal.aborted) setError(true);
            },
        );
        return () => ctrl.abort();
    }, [error]);

    const { remixes, sameName } = remixChoices(source, data?.worlds ?? []);
    const hasExisting = remixes.length > 0 || sameName.length > 0;
    const open = (world: OwnedWorld) => (
        <button key={world.id} type="button" className={choice()} onClick={() => onChoose(worldEditPath(world.id))}>
            {world.thumbnail && <img src={world.thumbnail} alt="" className={thumb} />}
            <span className={css({ flex: 1, minW: 0 })}>
                <span className={name}>{world.displayName}</span>
                <WorldEditInfo world={world} />
            </span>
            <HudIcon name="chevron" size={16} />
        </button>
    );
    return createPortal(
        <Dialog open title="編集・リミックス" onClose={() => onChoose(null)} closeButton>
            <div className={css({ minW: 0 })}>
                <p className={name}>{source.displayName}</p>
                {!source.worldId && <p className={note}>{remixSourceLabel(source)}</p>}
                {leaving && <p className={note}>編集画面に移ると今のインスタンスを退出します。</p>}
            </div>
            {error ? (
                <button type="button" className={choice()} onClick={() => setError(false)}>
                    一覧を読み込めませんでした。再試行
                </button>
            ) : !data ? (
                <p className={note} role="status">
                    自分のワールドを確認中…
                </p>
            ) : (
                <>
                    {remixes.length > 0 && (
                        <section className={section}>
                            <h3>リミックスの続きを編集</h3>
                            {remixes.map(open)}
                        </section>
                    )}
                    {sameName.length > 0 && (
                        <section className={section}>
                            <h3>同じ名前の自分のワールド</h3>
                            {sameName.map(open)}
                        </section>
                    )}
                    <div className={section}>
                        <button
                            type="button"
                            className={choice({ create: hasExisting ? 'secondary' : 'primary' })}
                            disabled={data.remaining === 0}
                            onClick={() => onChoose(worldCopyPath(source.url))}
                        >
                            <HudIcon name="plus" size={18} />
                            新しくリミックス
                        </button>
                        <p className={note}>
                            {data.remaining === 0
                                ? '作成数の上限です。「自分のワールド」で整理できます。'
                                : '保存すると自分のワールドが1つ増えます。リミックス元の名前と URL も記録されます。'}
                        </p>
                    </div>
                </>
            )}
        </Dialog>,
        document.body,
    );
}

const section = css({
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1fr)',
    gap: '2',
    fontSize: '13px',
    fontWeight: '600',
    color: 'textMuted',
});
const note = css({
    overflowWrap: 'anywhere',
    fontSize: '13px',
    fontWeight: '400',
    lineHeight: '1.6',
    color: 'textMuted',
});
const name = css({ display: 'block', color: 'text', fontSize: '15px', fontWeight: '700', overflowWrap: 'anywhere' });
const thumb = css({ w: '52px', h: '44px', objectFit: 'cover', borderRadius: '6px', flexShrink: 0 });
const choice = cva({
    base: {
        display: 'flex',
        alignItems: 'center',
        gap: '2.5',
        textAlign: 'left',
        p: '3',
        borderRadius: '10px',
        bg: 'surface',
        color: 'text',
        cursor: 'pointer',
        fontSize: '14px',
        fontWeight: '600',
        border: '1px solid',
        borderColor: 'border',
        _hover: { bg: 'surfaceHover', borderColor: 'borderStrong' },
        _disabled: { opacity: 0.5, cursor: 'not-allowed' },
    },
    variants: {
        create: {
            secondary: { justifyContent: 'center', bg: 'transparent', borderColor: 'borderStrong' },
            primary: {
                justifyContent: 'center',
                bg: 'primary',
                color: 'textOnPrimary',
                borderColor: 'transparent',
                _hover: { bg: 'primaryHover' },
            },
        },
    },
});
