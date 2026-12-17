import { css } from '@/styled-system/css';
import { WarningIcon } from '../hierarchy/hierarchyIcons';

/** その場で直す操作（押すとすぐ定義に反映する） */
export interface NoticeAction {
    label: string;
    onClick: () => void;
}

const actionButton = css({
    alignSelf: 'flex-start',
    padding: '4px 10px',
    borderRadius: '6px',
    border: '1px solid',
    borderColor: 'border',
    bg: 'surface',
    color: 'text',
    fontSize: '11px',
    fontWeight: '600',
    cursor: 'pointer',
    _hover: { bg: 'surfaceHover' },
});

/** 作者に知らせること（参照の問題・未対応の書き方など）。無ければ何も描かない。 */
export function EditorNotices({ messages, action }: { messages: readonly string[]; action?: NoticeAction }) {
    if (messages.length === 0) return null;
    return (
        <div
            role="status"
            className={css({
                display: 'flex',
                flexDirection: 'column',
                gap: '6px',
                padding: '8px 10px',
                borderRadius: '8px',
                border: '1px solid',
                borderColor: 'warning',
                bg: 'backgroundSubtle',
            })}
        >
            {messages.map((message, index) => (
                <div
                    // 同じ型の Component が 2 つあると、同じ文の知らせが並ぶ
                    key={`${index}:${message}`}
                    className={css({ display: 'flex', gap: '6px', fontSize: '11px', color: 'text', lineHeight: '1.5' })}
                >
                    <span className={css({ color: 'warning', flexShrink: 0, display: 'inline-flex', pt: '1px' })}>
                        <WarningIcon />
                    </span>
                    <span>{message}</span>
                </div>
            ))}
            {action && (
                <button type="button" onClick={action.onClick} className={actionButton}>
                    {action.label}
                </button>
            )}
        </div>
    );
}
