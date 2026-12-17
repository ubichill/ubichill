import { COMPONENT_CATEGORIES, type ComponentCategory, type WorldDefinition } from '@ubichill/shared';
import { Fragment, type ReactNode, useMemo, useState } from 'react';
import { PreviewImage } from '@/components/mods/PreviewImage';
import { MOD_CDN_URL } from '@/lib/mods/modCdn';
import type { EditorPackage } from '@/lib/mods/packages';
import { type PreviewImageSource, packagePreviewImage } from '@/lib/mods/previewImage';
import { css } from '@/styled-system/css';
import type { AvailableEntityKind } from '../../hooks/useAvailableEntityKinds';
import { type AssetNode, buildAssetTree } from '../../hooks/useModAssets';
import { COMPONENT_CATEGORY_LABELS } from '../../lib/componentPicker';
import { COMPONENT_DRAG_MIME, encodePrefabDrag, PREFAB_DRAG_MIME } from '../../lib/dnd';
import { PartIcon } from '../PartIcon';

type Dependency = NonNullable<WorldDefinition['spec']['dependencies']>[number];

interface EditorAssetsProps {
    kinds: AvailableEntityKind[];
    loading: boolean;
    /** YAML の dependencies（アセット取得先の per-mod base URL 解決に使う） */
    dependencies: Dependency[];
    packages: EditorPackage[];
    onAddPrefab: (pkg: EditorPackage, name: string) => void;
}

const IMAGE_EXT = /\.(png|jpe?g|gif|webp|svg|avif)$/i;
const CURSOR_EXT = /\.(cur|ani|ico)$/i;
const VIDEO_EXT = /\.(mp4|webm|mov)$/i;

/** ナビゲーション位置: [] = ルート（mod一覧）、[mod, ...folder] = 中。 */
type Path = string[];

export function EditorAssets({ kinds, loading, dependencies, packages, onAddPrefab }: EditorAssetsProps) {
    const treesByMod = useMemo(
        () =>
            new Map(
                packages.map(({ entry, manifest }) => [
                    entry.id,
                    buildAssetTree(
                        manifest.assets ?? [],
                        `${entry.baseUrl ?? MOD_CDN_URL}/${entry.id}/v${entry.version}`,
                    ),
                ]),
            ),
        [packages],
    );
    const modNames = useMemo(() => ['core', ...dependencies.map((d) => d.name)], [dependencies]);
    const [path, setPath] = useState<Path>([]);

    const componentsByMod = useMemo(() => {
        const map = new Map<string, AvailableEntityKind[]>();
        for (const k of kinds) {
            const arr = map.get(k.modName) ?? [];
            arr.push(k);
            map.set(k.modName, arr);
        }
        return map;
    }, [kinds]);

    // 現在表示するエントリ
    const entries = useMemo(
        () => buildEntries(path, modNames, componentsByMod, treesByMod, packages),
        [path, modNames, componentsByMod, treesByMod, packages],
    );

    return (
        <section
            className={css({
                bg: 'surface',
                display: 'flex',
                flexDirection: 'column',
                overflow: 'hidden',
                minH: 0,
                width: 'full',
                height: 'full',
            })}
        >
            {/* 一番上は下のドックのタブが「アセット」を示すので、階層に入ったときだけパンくずを出す */}
            {(path.length > 0 || loading) && <Toolbar path={path} onNavigate={setPath} loading={loading} />}
            <div
                className={css({
                    flex: 1,
                    overflowY: 'auto',
                    padding: '8px',
                    minH: 0,
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(96px, 1fr))',
                    gap: '8px',
                    alignContent: 'start',
                })}
            >
                {entries.length === 0 ? (
                    <div
                        className={css({
                            gridColumn: '1 / -1',
                            fontSize: '12px',
                            color: 'textSubtle',
                            padding: '8px',
                            textAlign: 'center',
                        })}
                    >
                        {path.length === 0 && modNames.length === 0
                            ? '「ワールド情報」モーダルからmodを追加してください'
                            : '(空)'}
                    </div>
                ) : (
                    entries.map((e) => (
                        <EntryTile
                            key={e.key}
                            entry={e}
                            onOpen={() => {
                                if (e.kind === 'mod') setPath([e.name]);
                                else if (e.kind === 'folder') setPath([...path, e.name]);
                                else if (e.kind === 'prefab') onAddPrefab(e.pkg, e.prefabName);
                            }}
                        />
                    ))
                )}
            </div>
        </section>
    );
}

// ============================================
// ツールバー (breadcrumb + 戻る)
// ============================================

function Toolbar({ path, onNavigate, loading }: { path: Path; onNavigate: (p: Path) => void; loading: boolean }) {
    return (
        <div
            className={css({
                padding: '8px 12px',
                borderBottom: '1px solid',
                borderColor: 'border',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                flexShrink: 0,
                fontSize: '11px',
            })}
        >
            <button
                type="button"
                onClick={() => onNavigate(path.slice(0, -1))}
                disabled={path.length === 0}
                title="上の階層へ"
                className={css({
                    width: '24px',
                    height: '24px',
                    bg: 'transparent',
                    border: '1px solid',
                    borderColor: 'border',
                    borderRadius: '4px',
                    color: 'textMuted',
                    cursor: 'pointer',
                    _disabled: { opacity: 0.4, cursor: 'not-allowed' },
                    _hover: { borderColor: 'primary' },
                })}
            >
                <BackIcon />
            </button>
            <div className={css({ display: 'flex', alignItems: 'center', gap: '4px', flex: 1, minW: 0 })}>
                <Crumb label="アセット" onClick={() => onNavigate([])} active={path.length === 0} />
                {path.map((seg, i) => (
                    <Fragment key={`${seg}-${i}`}>
                        <span className={css({ color: 'textSubtle' })}>›</span>
                        <Crumb
                            label={seg}
                            active={i === path.length - 1}
                            onClick={() => onNavigate(path.slice(0, i + 1))}
                        />
                    </Fragment>
                ))}
            </div>
            {loading && <span className={css({ color: 'textSubtle' })}>読み込み中...</span>}
        </div>
    );
}

function Crumb({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
    return (
        <button
            type="button"
            onClick={onClick}
            className={css({
                padding: '2px 6px',
                bg: 'transparent',
                border: 'none',
                color: active ? 'text' : 'textMuted',
                fontWeight: active ? '600' : '500',
                cursor: 'pointer',
                fontSize: '11px',
                borderRadius: '4px',
                _hover: { bg: 'surfaceHover' },
            })}
        >
            {label}
        </button>
    );
}

// ============================================
// エントリ構築 (現在のパスから表示候補を組み立て)
// ============================================

type Entry =
    | {
          kind: 'prefab';
          key: string;
          name: string;
          prefabName: string;
          pkg: EditorPackage;
          thumbnail?: PreviewImageSource;
      }
    | { kind: 'mod'; key: string; name: string; thumbnail?: PreviewImageSource }
    | { kind: 'folder'; key: string; name: string }
    /** 部品の種類の見出し（Components の中） */
    | { kind: 'heading'; key: string; name: string }
    | {
          kind: 'component';
          key: string;
          name: string;
          componentType: string;
          modName: string;
          category: ComponentCategory;
          thumbnail?: PreviewImageSource;
      }
    | { kind: 'file'; key: string; name: string; url: string };

function buildEntries(
    path: Path,
    modNames: string[],
    componentsByMod: Map<string, AvailableEntityKind[]>,
    treesByMod: Map<string, AssetNode[]>,
    packages: EditorPackage[],
): Entry[] {
    if (path.length === 0) {
        return modNames.map((name) => {
            const pkg = packages.find((p) => p.entry.id === name);
            return {
                kind: 'mod',
                key: `mod:${name}`,
                name,
                thumbnail: pkg ? packagePreviewImage(pkg, pkg.manifest.thumbnail, MOD_CDN_URL) : undefined,
            };
        });
    }
    const [modName, ...rest] = path;
    // mod直下: Components フォルダ + Files フォルダ (実体があるときのみ)
    if (rest.length === 0) {
        const comps = componentsByMod.get(modName) ?? [];
        const tree = treesByMod.get(modName) ?? [];
        const out: Entry[] = [];
        const pkg = packages.find((p) => p.entry.id === modName);
        if (pkg)
            for (const [name, prefab] of Object.entries(pkg.manifest.prefabs ?? {}))
                out.push({
                    kind: 'prefab',
                    key: `prefab:${name}`,
                    name: prefab.name,
                    prefabName: name,
                    pkg,
                    thumbnail: packagePreviewImage(pkg, prefab.thumbnail, MOD_CDN_URL),
                });
        if (comps.length > 0) out.push({ kind: 'folder', key: 'folder:Components', name: 'Components' });
        if (tree.length > 0) out.push({ kind: 'folder', key: 'folder:Files', name: 'Files' });
        return out;
    }
    if (rest[0] === 'Components') {
        const comps = componentsByMod.get(modName) ?? [];
        // 見た目・スクリプト・データの見出しで分ける。部品の無い種類は見出しも出さない
        return COMPONENT_CATEGORIES.flatMap((category): Entry[] => {
            const inCategory = comps.filter((c) => c.category === category);
            if (inCategory.length === 0) return [];
            return [
                { kind: 'heading', key: `heading:${category}`, name: COMPONENT_CATEGORY_LABELS[category] },
                ...inCategory.map(
                    (c): Entry => ({
                        kind: 'component',
                        key: `comp:${c.kind}`,
                        // 表示名があればそれ（本体の部品は「イメージ」「テキスト」など、型の名前の読み）、無ければ型の名前
                        name: c.displayName ?? (c.kind.split(':').slice(1).join(':') || c.kind),
                        componentType: c.kind,
                        modName,
                        category: c.category,
                        thumbnail: c.thumbnail,
                    }),
                ),
            ];
        });
    }
    if (rest[0] === 'Files') {
        // path = [mod, "Files", folder1, folder2, ...]
        const folderPath = rest.slice(1);
        const tree = treesByMod.get(modName) ?? [];
        const node = walkTree(tree, folderPath);
        if (!node) return [];
        return node.map((n) =>
            n.kind === 'folder'
                ? { kind: 'folder', key: `folder:${n.name}`, name: n.name }
                : { kind: 'file', key: `file:${n.path}`, name: n.name, url: n.url },
        );
    }
    return [];
}

function walkTree(nodes: AssetNode[], folders: string[]): AssetNode[] | null {
    let cur: AssetNode[] = nodes;
    for (const seg of folders) {
        const next = cur.find((n) => n.kind === 'folder' && n.name === seg);
        if (next?.kind !== 'folder') return null;
        cur = next.children;
    }
    return cur;
}

// ============================================
// タイル (グリッド 1 セル)
// ============================================

function EntryTile({ entry, onOpen }: { entry: Entry; onOpen: () => void }) {
    if (entry.kind === 'heading') return <h3 className={headingStyle}>{entry.name}</h3>;
    if (entry.kind === 'prefab')
        return (
            <button
                type="button"
                className={tileButtonStyle}
                onClick={onOpen}
                draggable
                onDragStart={(e) => {
                    e.dataTransfer.setData(
                        PREFAB_DRAG_MIME,
                        encodePrefabDrag({ modId: entry.pkg.entry.id, name: entry.prefabName }),
                    );
                    e.dataTransfer.effectAllowed = 'copy';
                }}
                title={`${entry.name} — 押すと画面の真ん中に、ワールドへドラッグするとその場所に置きます`}
            >
                <ThumbBox>
                    <PreviewImage source={entry.thumbnail} alt="" fallback={<PrefabIcon />} />
                </ThumbBox>
                <span className={tileLabelStyle}>{entry.name}</span>
                <span className={css({ fontSize: '11px', color: 'textSubtle', whiteSpace: 'nowrap' })}>プレハブ</span>
            </button>
        );
    if (entry.kind === 'mod' || entry.kind === 'folder') {
        return (
            <button
                type="button"
                onDoubleClick={onOpen}
                onClick={onOpen}
                title={entry.name}
                className={tileButtonStyle}
            >
                {entry.kind === 'mod' ? (
                    <ThumbBox>
                        <PreviewImage source={entry.thumbnail} alt="" fallback={<ModFolderIcon />} />
                    </ThumbBox>
                ) : (
                    <FolderIcon />
                )}
                <span className={tileLabelStyle}>{entry.name === 'core' ? '本体の標準部品' : entry.name}</span>
            </button>
        );
    }
    if (entry.kind === 'component') {
        return (
            <div
                draggable
                onDragStart={(e) => {
                    e.dataTransfer.setData(COMPONENT_DRAG_MIME, entry.componentType);
                    e.dataTransfer.setData('text/plain', entry.componentType);
                    e.dataTransfer.effectAllowed = 'copy';
                }}
                title={`${entry.componentType} — Entity か、ワールドの空いたところへドラッグして追加`}
                className={css({
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: '4px',
                    padding: '6px 4px',
                    bg: 'background',
                    border: '1px solid',
                    borderColor: 'border',
                    borderRadius: '8px',
                    cursor: 'grab',
                    _active: { cursor: 'grabbing' },
                    _hover: { borderColor: 'primary' },
                })}
            >
                <ThumbBox>
                    <PreviewImage
                        source={entry.thumbnail}
                        alt=""
                        fallback={<PartIcon type={entry.componentType} category={entry.category} size={36} />}
                    />
                </ThumbBox>
                <span className={tileLabelStyle}>{entry.name === 'core' ? '本体の標準部品' : entry.name}</span>
            </div>
        );
    }
    // file
    return (
        <a
            href={entry.url}
            target="_blank"
            rel="noreferrer"
            title={entry.url}
            className={css({
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: '4px',
                padding: '6px 4px',
                bg: 'background',
                border: '1px solid',
                borderColor: 'border',
                borderRadius: '8px',
                textDecoration: 'none',
                color: 'text',
                _hover: { borderColor: 'primary' },
            })}
        >
            <FileThumb name={entry.name} url={entry.url} />
            <span className={tileLabelStyle}>{entry.name === 'core' ? '本体の標準部品' : entry.name}</span>
        </a>
    );
}

function FileThumb({ name, url }: { name: string; url: string }) {
    const isImage = IMAGE_EXT.test(name);
    const isCursor = CURSOR_EXT.test(name);
    const isVideo = VIDEO_EXT.test(name);
    return (
        <ThumbBox>
            {isImage || isCursor ? (
                // .cur / .ani / .ico は Chrome なら <img> で描画できる。失敗時は FileIcon に fallback。
                <ImgWithFallback src={url} alt={name} fallback={<FileIcon />} />
            ) : isVideo ? (
                <video
                    src={url}
                    muted
                    preload="metadata"
                    className={css({ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' })}
                >
                    <track kind="captions" />
                </video>
            ) : (
                <FileIcon />
            )}
        </ThumbBox>
    );
}

function ThumbBox({ children }: { children: ReactNode }) {
    return (
        <div
            className={css({
                width: '64px',
                height: '64px',
                bg: 'surface',
                borderRadius: '4px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                overflow: 'hidden',
                flexShrink: 0,
            })}
        >
            {children}
        </div>
    );
}

function ImgWithFallback({ src, alt, fallback }: { src: string; alt: string; fallback: ReactNode }) {
    const [failed, setFailed] = useState(false);
    if (failed) return <>{fallback}</>;
    return (
        <img
            src={src}
            alt={alt}
            loading="lazy"
            onError={() => setFailed(true)}
            className={css({ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' })}
        />
    );
}

// ============================================
// アイコン群
// ============================================

const tileButtonStyle = css({
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: '4px',
    padding: '8px 4px',
    bg: 'background',
    border: '1px solid',
    borderColor: 'border',
    borderRadius: '8px',
    cursor: 'pointer',
    _hover: { borderColor: 'primary' },
});

const headingStyle = css({
    gridColumn: '1 / -1',
    fontSize: '11px',
    fontWeight: '600',
    color: 'textMuted',
    pt: '4px',
});

const tileLabelStyle = css({
    fontSize: '11px',
    color: 'text',
    fontWeight: '500',
    textAlign: 'center',
    width: '100%',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    padding: '0 2px',
});

function BackIcon() {
    return (
        <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            aria-hidden="true"
        >
            <path d="M15 18l-6-6 6-6" />
        </svg>
    );
}

function FolderIcon() {
    return (
        <svg width="40" height="40" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path
                d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"
                fill="#d4c4ab"
                stroke="#b0a48e"
                strokeWidth="1"
            />
        </svg>
    );
}

function ModFolderIcon() {
    return (
        <svg width="40" height="40" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" fill="#1b2a44" />
            <path d="M8 12h8M12 8v8" stroke="white" strokeWidth="2" strokeLinecap="round" />
        </svg>
    );
}

function PrefabIcon() {
    return (
        <svg width="40" height="40" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <rect x="3" y="9" width="10" height="10" rx="2" fill="#f5ecdf" stroke="#1b2a44" strokeWidth="1.5" />
            <rect x="11" y="4" width="10" height="10" rx="2" fill="#f5ecdf" stroke="#1b2a44" strokeWidth="1.5" />
        </svg>
    );
}

function FileIcon() {
    return (
        <svg
            width="32"
            height="32"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            aria-hidden="true"
        >
            <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" />
            <path d="M14 3v6h6" />
        </svg>
    );
}
