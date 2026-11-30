import { fillFeedText, readCoreData, TextDataSchema } from '@ubichill/core-components';
import { type ComponentInstance, feedItemValues } from '@ubichill/shared';
import type React from 'react';
import { cva } from '@/styled-system/css';
import { useFeedBinding } from './feedBinding';
import { surfacePlacement } from './surfacePlacement';

/**
 * `core:text` の面。ワールド作者が置いた文字（看板・案内）を描く。色と大きさは作者が決めるので style で渡す
 * （どちらも schema で #RRGGBB・数値に限っている）。文字がまだ無ければ枠だけ出す。
 */
export const CoreTextSign: React.FC<{ entity: ComponentInstance }> = ({ entity }) => {
    const parsed = readCoreData(TextDataSchema, entity.data ?? {});
    const entityId = entity.entityId ?? entity.id;
    const binding = useFeedBinding({ source: parsed.data?.source ?? '', item: parsed.data?.item ?? 1 });
    // フィードの指した件が無い文は描かない
    if (!parsed.success || binding.kind === 'missing' || binding.kind === 'pending') return null;
    const { size, color, background, align, bold } = parsed.data;
    const text =
        binding.kind === 'item'
            ? fillFeedText(parsed.data.text, feedItemValues(binding.feed, binding.item))
            : parsed.data.text;
    const sample = binding.kind === 'item' && binding.sample;
    const empty = text.trim() === '';
    return (
        <div
            data-text-sign={entityId}
            className={sign({ align, bold, empty, sample })}
            style={{
                ...surfacePlacement(entity),
                color,
                fontSize: size,
                backgroundColor: background === 'transparent' ? undefined : background,
            }}
        >
            {empty ? '文字' : text}
        </div>
    );
};

const sign = cva({
    base: {
        px: '0.6em',
        py: '0.3em',
        borderRadius: '8px',
        lineHeight: '1.5',
        whiteSpace: 'pre-wrap',
        overflowWrap: 'anywhere',
        wordBreak: 'auto-phrase',
    },
    variants: {
        align: { left: { textAlign: 'left' }, center: { textAlign: 'center' }, right: { textAlign: 'right' } },
        bold: { true: { fontWeight: 'bold' }, false: { fontWeight: 'normal' } },
        // エディタの見本（まだフィードに件が無い）は薄く出す
        sample: { true: { opacity: 0.55 }, false: {} },
        empty: { true: { border: '2px dashed', borderColor: 'borderStrong', opacity: 0.6 }, false: {} },
    },
});
