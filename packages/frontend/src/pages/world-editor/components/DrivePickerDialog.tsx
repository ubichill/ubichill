import { formatBytes, type StoredFile } from '@ubichill/shared';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { StoredFileThumb } from '@/components/storage/StoredFileThumb';
import { MoreButton } from '@/components/ui/MoreButton';
import { autoLoads, fileKey, INITIAL_MORE_LOAD, type MoreLoadState, moreLoadAfter } from '@/lib/account/storage';
import { fetchMyStorage, fetchMyStoredFiles } from '@/lib/account/storageApi';
import { type AssetAccept, acceptedName, pickableFiles } from '@/lib/worlds/worldAssets';
import { css } from '@/styled-system/css';
import { Modal } from './Modal';

interface Listing {
    files: StoredFile[];
    next: string | null;
}

/**
 * ドライブ（設定の「ストレージ」と同じ一覧）から、欄で使えるファイルを選ぶ。押したらその場で選んで閉じる。
 * body に出す（コントロールパネル・インスペクタの重なりの下に隠れない）。一覧は新しい順で、続きは下まで見たら読む。
 */
export function DrivePickerDialog({
    accept,
    onPick,
    onClose,
}: {
    accept: AssetAccept;
    onPick: (file: StoredFile) => void;
    onClose: () => void;
}) {
    const [listing, setListing] = useState<Listing | null>(null);
    const [error, setError] = useState('');
    const [more, setMore] = useState<MoreLoadState>(INITIAL_MORE_LOAD);

    useEffect(() => {
        const ctrl = { cancelled: false };
        fetchMyStorage()
            .then(
                (overview) => !ctrl.cancelled && setListing({ files: overview.files.items, next: overview.files.next }),
            )
            .catch((e: unknown) => !ctrl.cancelled && setError(e instanceof Error ? e.message : '読み込めません'));
        return () => {
            ctrl.cancelled = true;
        };
    }, []);

    const loadMore = async (cursor: string) => {
        setMore((state) => moreLoadAfter(state, 'start'));
        try {
            const page = await fetchMyStoredFiles(cursor);
            setListing((current) => {
                const seen = new Set(current?.files.map(fileKey));
                return {
                    files: [...(current?.files ?? []), ...page.items.filter((file) => !seen.has(fileKey(file)))],
                    next: page.next,
                };
            });
            setError('');
            setMore((state) => moreLoadAfter(state, 'success'));
        } catch (e) {
            setError(e instanceof Error ? e.message : '読み込めませんでした');
            setMore((state) => moreLoadAfter(state, 'failure'));
        }
    };

    const shown = listing ? pickableFiles(listing.files, accept) : [];
    const next = listing?.next ?? null;

    return createPortal(
        <Modal open onClose={onClose} title="ドライブ" width="560px">
            <div className={css({ display: 'flex', flexDirection: 'column', gap: '3' })}>
                {error && (
                    <p role="alert" className={css({ fontSize: '12px', color: 'errorText' })}>
                        {error}
                    </p>
                )}
                {!listing && !error && <p className={note}>読み込み中...</p>}
                {listing && shown.length === 0 && !next && <p className={note}>{acceptedName(accept)}はありません。</p>}
                {shown.length > 0 && (
                    <ul className={grid}>
                        {shown.map((file) => (
                            <li key={fileKey(file)}>
                                <button
                                    type="button"
                                    className={tile}
                                    aria-label={`${new Date(file.createdAt).toLocaleDateString('ja-JP')} の ${formatBytes(file.bytes)}（${file.width} × ${file.height}）を選ぶ`}
                                    onClick={() => onPick(file)}
                                >
                                    <StoredFileThumb file={file} size="tile" />
                                </button>
                            </li>
                        ))}
                    </ul>
                )}
                {next && (
                    <MoreButton
                        loading={more.loading}
                        auto={autoLoads(more, next)}
                        onMore={() => void loadMore(next)}
                    />
                )}
            </div>
        </Modal>,
        document.body,
    );
}

const note = css({ fontSize: '13px', color: 'textMuted' });

const grid = css({
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(112px, 1fr))',
    gap: '2',
});

const tile = css({
    display: 'block',
    w: 'full',
    p: 0,
    border: '2px solid transparent',
    borderRadius: '10px',
    bg: 'transparent',
    cursor: 'pointer',
    _hover: { borderColor: 'primary' },
    _focusVisible: { borderColor: 'primary', outline: 'none' },
});
