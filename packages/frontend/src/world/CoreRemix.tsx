import type { ComponentInstance } from '@ubichill/shared';
import type React from 'react';
import { RemixIcon } from './partIcons';
import { partButton, partButtonLabel } from './partStyles';
import { ScriptBadge } from './ScriptBadge';
import { surfacePlacement } from './surfacePlacement';
import { useEntityScript } from './useEntityScript';

const DEFAULT_LABEL = 'コピーして編集';

/**
 * `core:remix`。押すと、このワールドのコピーを自分の新しいワールドとして編集画面で開く。同じ Entity に UI のボタンがあれば
 * それで動き、自分では描かない。無ければ標準のボタンを出す。
 */
export const CoreRemix: React.FC<{ entity: ComponentInstance }> = ({ entity }) => {
    const { script, onButton, ready, run } = useEntityScript(entity);
    const label = script?.label || DEFAULT_LABEL;
    if (onButton) return <ScriptBadge entity={entity} label={label} icon={<RemixIcon size={12} />} />;
    return (
        <div data-remix={entity.entityId ?? entity.id} style={{ ...surfacePlacement(entity), pointerEvents: 'auto' }}>
            <button type="button" className={partButton} disabled={!ready()} onClick={() => run(label)}>
                <RemixIcon size={20} />
                <span className={partButtonLabel}>{label}</span>
            </button>
        </div>
    );
};
