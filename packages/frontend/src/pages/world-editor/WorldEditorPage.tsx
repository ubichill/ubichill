import type { WorldVisibility } from '@ubichill/shared';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { ConsolePanel } from '@/components/console/ConsolePanel';
import { ConsoleStatusBar } from '@/components/console/ConsoleStatusBar';
import { useConsoleEntries } from '@/components/console/useConsoleEntries';
import { signInPath } from '@/lib/account/authEntry';
import { consoleCounts } from '@/lib/console/console';
import { appConsole, logConsole } from '@/lib/console/consoleStore';
import { useSession } from '@/lib/session';
import { saveWorldVisibility } from '@/lib/worlds/instancesApi';
import { css } from '@/styled-system/css';
import { EditorAssets } from './components/assets/EditorAssets';
import { type BottomDockTab, BottomDockTabs } from './components/BottomDockTabs';
import { ControlPanelTabs } from './components/ControlPanelTabs';
import { DockSlot } from './components/DockSlot';
import { EditorHeader } from './components/EditorHeader';
import { EditorStage, stageViewCenter } from './components/EditorStage';
import { WorldInfoForm } from './components/forms/WorldInfoForm';
import { YamlEditorForm } from './components/forms/YamlEditorForm';
import { EditorHierarchy } from './components/hierarchy/EditorHierarchy';
import { EntityInspector } from './components/inspector/EntityInspector';
import { DEFAULT_ENVIRONMENT, EnvironmentInspector } from './components/inspector/EnvironmentInspector';
import { MobileLeftHandle } from './components/MobileLeftHandle';
import { MobileRightHandle } from './components/MobileRightHandle';
import { Modal } from './components/Modal';
import { ModManager } from './components/mods/ModManager';
import { PanelSection } from './components/PanelSection';
import { PrefabControls } from './components/PrefabControls';
import { PublishPanel } from './components/PublishPanel';
import { PublishSetupDialog } from './components/PublishSetupDialog';
import type { ThumbnailTaken } from './components/ThumbnailCamera';
import { useArrowNudge } from './hooks/useArrowNudge';
import { useAvailableEntityKinds } from './hooks/useAvailableEntityKinds';
import { useDefinition } from './hooks/useDefinition';
import { useLogNewWarnings } from './hooks/useEditorConsole';
import { useEditorModals } from './hooks/useEditorModals';
import { useEntityOps } from './hooks/useEntityOps';
import { useEntitySelection } from './hooks/useEntitySelection';
import { useMobilePanels } from './hooks/useMobilePanels';
import { usePrefabPlacement } from './hooks/usePrefabPlacement';
import { usePublishSetup } from './hooks/usePublishSetup';
import { type SaveResult, useWorldEditorApi } from './hooks/useWorldEditorApi';
import { failureTitle, stageLabel } from './lib/actionFailure';
import { SNAP_STEP } from './lib/dragHelpers';
import {
    blockingChecks,
    type CheckTarget,
    compatibilityMessage,
    controlPanelAlert,
    type EditorAction,
    editorChecks,
} from './lib/editorChecks';
import { findEntityPath, flattenForStage, getEntityAt, updateEntityAt } from './lib/entityTree';
import {
    editorCoreProblems,
    editorFeedProblems,
    editorReferenceProblems,
    problemsByEntity,
} from './lib/referenceProblems';
import { guardsUnload, withSavedFields } from './lib/savedDefinition';
import { missingImagesNotice } from './lib/thumbnailShot';
import { editorButton } from './recipes/button';

export function WorldEditorPage() {
    const { worldId } = useParams<{ worldId?: string }>();
    const navigate = useNavigate();
    const { data: session, isPending } = useSession();
    const isEdit = !!worldId;

    // エラー・警告・操作の結果は、画面に通知を出さずコンソールに溜める（最後の 1 件は下のステータスバーに出る）。
    // プレビューで読み込めなかった mod・mod のログも同じコンソールに入る。開いた時点で前の画面の記録は消す
    const consoleEntries = useConsoleEntries();
    useEffect(() => appConsole.clear(), []);
    const [bottomTab, setBottomTab] = useState<BottomDockTab>('assets');
    const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);
    const reportError = useCallback((source: string, message: string) => {
        if (message) logConsole({ level: 'error', source, message });
    }, []);
    const reportLoadError = useCallback((message: string) => reportError('読み込み', message), [reportError]);
    const reportEditorError = useCallback((message: string) => reportError('エディタ', message), [reportError]);

    // 外部のワールドのコピーから始める（`/worlds/new?from=<ワールドの URL>`）
    const [copyFrom] = useState(() =>
        isEdit ? undefined : (new URLSearchParams(window.location.search).get('from') ?? undefined),
    );
    const reportCopied = useCallback((sourceUrl: string) => {
        logConsole({
            level: 'info',
            source: '読み込み',
            message: `${sourceUrl} のワールドをコピーしました。保存すると、このサーバーの新しいワールドになります（元のワールドは変わりません）`,
        });
    }, []);
    const {
        definition,
        setDefinition,
        setSavedYaml,
        loading,
        loadError,
        dirty,
        updateEntities,
        publishState,
        setPublishState,
        visibility,
        setVisibility,
    } = useDefinition({
        isEdit,
        worldId,
        copyFrom,
        onError: reportLoadError,
        onCopied: reportCopied,
    });

    const handleSaveResult = useCallback((result: SaveResult) => {
        if (!result.ok) {
            // コンソールは出どころの欄に段階が出るので、文は理由だけにする
            logConsole({ level: 'error', source: stageLabel(result.stage), message: result.message });
            return;
        }
        const message = result.stage === 'publish' ? '公開しました' : '下書きを保存しました';
        logConsole({ level: 'info', source: stageLabel(result.stage), message });
    }, []);

    // 公開範囲は定義の外（署名しない）なので、保存・公開を待たずにその場で変える
    const changeVisibility = useCallback(
        async (next: WorldVisibility) => {
            if (!worldId || next === visibility) return;
            const previous = visibility;
            setVisibility(next);
            try {
                await saveWorldVisibility(worldId, next);
                logConsole({
                    level: 'info',
                    source: '公開範囲',
                    message: next === 'public' ? 'パブリックにしました' : 'プライベートにしました',
                });
            } catch (e) {
                setVisibility(previous);
                logConsole({
                    level: 'error',
                    source: '公開範囲',
                    message: e instanceof Error ? e.message : '公開範囲を変えられませんでした',
                });
            }
        },
        [worldId, visibility, setVisibility],
    );

    const publishSetup = usePublishSetup();
    const editorApi = useWorldEditorApi({
        requestPublishSetup: publishSetup.request,
        isEdit,
        worldId,
        definition,
        publishState,
        dirty,
        // 保存を待つ間の編集を残すため、エディタが決めた項目だけ差し替える（違いは未保存として残る）
        onSaved: (text, fields) => {
            setSavedYaml(text);
            setDefinition((prev) => withSavedFields(prev, fields));
        },
        onPublishStateChange: setPublishState,
        onResult: handleSaveResult,
        onError: reportEditorError,
    });

    const { kinds, packages, error: packagesError, loading: kindsLoading } = useAvailableEntityKinds(definition);
    const modals = useEditorModals({ definition, onCommit: setDefinition });

    const openedPackage = useRef(false);
    useEffect(() => {
        if (!loading && !openedPackage.current && new URLSearchParams(window.location.search).has('addMod')) {
            openedPackage.current = true;
            modals.openControlPanel('mods');
        }
    }, [loading, modals.openControlPanel]);

    const selection = useEntitySelection();
    const stageRoot = useRef<HTMLDivElement>(null);
    const viewCenter = useCallback(() => stageViewCenter(stageRoot.current), []);
    const ops = useEntityOps({ definition, updateEntities, kinds, selection, viewCenter });
    const reportPlacementError = useCallback((message: string) => reportError('配置', message), [reportError]);
    const placePrefab = usePrefabPlacement({
        definition,
        setDefinition,
        packages,
        selectEntity: selection.selectEntity,
        viewCenter,
        onError: reportPlacementError,
    });
    const entityProblemList = useMemo(
        () => [
            ...editorReferenceProblems(definition.spec.initialEntities, kinds),
            ...editorCoreProblems(definition.spec.initialEntities),
            ...editorFeedProblems(definition.spec.initialEntities),
        ],
        [definition.spec.initialEntities, kinds],
    );
    const referenceProblems = useMemo(() => problemsByEntity(entityProblemList), [entityProblemList]);
    const checks = useMemo(
        () =>
            editorChecks({
                displayName: definition.spec.displayName,
                worldName: definition.metadata.name,
                thumbnail: definition.spec.thumbnail,
                yamlError: modals.activeTab === 'yaml' ? modals.yamlError : '',
                referenceProblems: entityProblemList,
                packagesError,
                compatibility: compatibilityMessage(definition.spec.requires),
            }),
        [
            definition.spec.displayName,
            definition.metadata.name,
            definition.spec.thumbnail,
            definition.spec.requires,
            modals.activeTab,
            modals.yamlError,
            entityProblemList,
            packagesError,
        ],
    );
    const consoleWarnings = useMemo(
        () =>
            checks
                .filter((check) => check.severity === 'warning')
                .map((check) => ({
                    source: check.target?.kind === 'entity' ? 'Entity' : 'mod',
                    message: check.message,
                })),
        [checks],
    );
    useLogNewWarnings(consoleWarnings, logConsole);
    const mobile = useMobilePanels();

    // 認証ガード
    useEffect(() => {
        if (!isPending && !session) navigate(signInPath(`${window.location.pathname}${window.location.search}`));
    }, [isPending, session, navigate]);

    const flatNodes = useMemo(
        () => flattenForStage(definition.spec.initialEntities),
        [definition.spec.initialEntities],
    );

    // 止める項目があれば保存しない（ボタンは押せないが Cmd/Ctrl+S・閉じる時の保存はここを通る）
    const validate = useCallback(
        (action: EditorAction): boolean => {
            const blocker = blockingChecks(checks, action)[0];
            if (blocker) {
                reportError('エディタ', blocker.message);
                return false;
            }
            return true;
        },
        [checks, reportError],
    );

    // 下書き保存（準備不要）。公開中のワールドでも公開中の版は変わらない。
    const saveDraft = useCallback(async () => validate('draft') && editorApi.saveDraft(), [validate, editorApi]);
    // 作者アカウントで署名して公開（準備が足りなければ公開の準備ダイアログ）。
    const publish = useCallback(async () => validate('publish') && editorApi.publish(), [validate, editorApi]);

    const handleSave = useCallback(() => {
        void saveDraft();
    }, [saveDraft]);

    // コントロールパネルを閉じる。編集モードでは未保存の変更を保存してから閉じる。
    // 新規作成時は閉じるだけで破棄する（作成は「作成」ボタン or Cmd/Ctrl+S）。
    const handleCloseControlPanel = useCallback(() => {
        if (isEdit) {
            if (modals.activeTab === 'yaml' && modals.yamlError) {
                reportError('YAML', modals.yamlError);
                return;
            }
            if (dirty) void saveDraft();
        }
        modals.closeControlPanel();
    }, [isEdit, dirty, saveDraft, reportError, modals.activeTab, modals.yamlError, modals.closeControlPanel]);

    // 確認項目の「開く / 選択」。Entity はコントロールパネルを閉じてヒエラルキーで選ぶ。
    const goToCheck = useCallback(
        (target: CheckTarget) => {
            if (target.kind === 'tab') {
                modals.switchTab(target.tab);
                return;
            }
            const path = findEntityPath(definition.spec.initialEntities, target.entityId);
            if (!path) return;
            selection.selectEntity(path);
            modals.closeControlPanel();
        },
        [modals.switchTab, modals.closeControlPanel, definition.spec.initialEntities, selection.selectEntity],
    );

    // サムネイルを撮る間はコントロールパネルを閉じ、撮り終えたら（やめたら）ワールド情報に戻る。
    // 選んだ Entity は外す（撮る間は枠が見えないので、Delete などで気づかずに消さないように）
    const [shooting, setShooting] = useState(false);
    const startShooting = useCallback(() => {
        selection.selectEntity(null);
        modals.closeControlPanel();
        setShooting(true);
    }, [selection.selectEntity, modals.closeControlPanel]);
    const camera = useMemo(() => {
        if (!shooting) return null;
        const finish = () => {
            setShooting(false);
            modals.openControlPanel('info');
        };
        return {
            onTaken: ({ url, missingImages }: ThumbnailTaken) => {
                setDefinition((prev) => ({ ...prev, spec: { ...prev.spec, thumbnail: url } }));
                const notice = missingImagesNotice(missingImages);
                if (notice) logConsole({ level: 'warning', source: 'サムネイル', message: notice });
                finish();
            },
            onCancel: finish,
        };
    }, [shooting, setDefinition, modals.openControlPanel]);

    const showConsole = useCallback(() => {
        setBottomTab('console');
        modals.closeControlPanel();
    }, [modals.closeControlPanel]);

    const latestEntry = consoleEntries.at(-1);
    const consoleCount = useMemo(() => consoleCounts(consoleEntries), [consoleEntries]);
    const headerAlert = useMemo(
        () =>
            controlPanelAlert(
                editorApi.failure ? `${failureTitle(editorApi.failure.stage)}: ${editorApi.failure.message}` : null,
                checks,
            ),
        [editorApi.failure, checks],
    );

    // 戻るボタン。未保存なら確認モーダルを出す。
    const handleBack = useCallback(() => {
        if (dirty) setLeaveConfirmOpen(true);
        else navigate(-1);
    }, [dirty, navigate]);

    // 再読み込み・タブを閉じるときは確認モーダルを出せないので、ブラウザの確認に任せる
    const unloadGuarded = guardsUnload({ dirty, loading, loadError });
    useEffect(() => {
        if (!unloadGuarded) return;
        const onBeforeUnload = (e: BeforeUnloadEvent) => e.preventDefault();
        window.addEventListener('beforeunload', onBeforeUnload);
        return () => window.removeEventListener('beforeunload', onBeforeUnload);
    }, [unloadGuarded]);

    const handleDiscardAndLeave = useCallback(() => {
        setLeaveConfirmOpen(false);
        navigate(-1);
    }, [navigate]);

    const handleSaveAndLeave = useCallback(async () => {
        setLeaveConfirmOpen(false);
        const ok = await saveDraft();
        if (ok && isEdit) navigate(-1);
    }, [saveDraft, isEdit, navigate]);

    const selectedEntity = selection.selectedPath
        ? getEntityAt(definition.spec.initialEntities, selection.selectedPath)
        : null;
    const nudgeSelected = useCallback(
        (position: { x: number; y: number }) => {
            if (selection.selectedPath) ops.patchEntityTransform(selection.selectedPath, position);
        },
        [selection.selectedPath, ops.patchEntityTransform],
    );
    useArrowNudge({ selected: selectedEntity, enabled: !modals.open && !shooting, onNudge: nudgeSelected });

    useEffect(() => {
        const onKeyDown = (e: KeyboardEvent) => {
            if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 's') return;
            e.preventDefault();
            if (editorApi.saving) return;
            handleSave();
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [handleSave, editorApi.saving]);

    if (isPending || !session) return <CenteredMessage text="読み込み中..." />;
    if (loading) return <CenteredMessage text="ワールドを読み込み中..." />;
    if (loadError) {
        return (
            <CenteredMessage text={loadError}>
                <button type="button" className={editorButton({ intent: 'secondary' })} onClick={() => navigate(-1)}>
                    戻る
                </button>
            </CenteredMessage>
        );
    }

    const title =
        (definition.spec.displayName?.trim() || (isEdit ? 'ワールドを編集' : '新しいワールド')) +
        (isEdit ? '' : ' (未保存)');

    return (
        <div
            className={css({
                position: 'fixed',
                inset: 0,
                display: 'grid',
                gridTemplateRows: { base: 'auto 1fr 168px', md: 'auto 1fr 220px' },
                gridTemplateColumns: { base: 'minmax(0, 1fr)', md: '240px minmax(0, 1fr) 320px' },
                gridTemplateAreas: {
                    base: `"header" "center" "bottom"`,
                    md: `"header header header" "left center right" "bottom bottom bottom"`,
                },
                bg: 'background',
                color: 'text',
                overflow: 'hidden',
            })}
        >
            <div className={css({ gridArea: 'header', minW: 0 })}>
                <EditorHeader
                    title={title}
                    dirty={dirty}
                    snapEnabled={mobile.snapEnabled}
                    onToggleSnap={mobile.toggleSnap}
                    onBack={handleBack}
                    onOpenControlPanel={() => {
                        setShooting(false);
                        modals.openControlPanel();
                    }}
                    publishState={isEdit ? publishState : null}
                    alert={headerAlert}
                />
            </div>

            <DockSlot
                area="left"
                mobileVisible={mobile.leftOpen}
                mobileTitle="ヒエラルキー"
                onMobileClose={mobile.closeLeft}
            >
                <EditorHierarchy
                    entities={definition.spec.initialEntities}
                    kinds={kinds}
                    selectedPath={selection.selectedPath}
                    selectedComponentIndex={selection.selectedComponentIndex}
                    hiddenPaths={selection.hiddenPaths}
                    onSelectEntity={(p) => {
                        selection.selectEntity(p);
                        mobile.closeLeft();
                    }}
                    onSelectComponent={selection.selectComponent}
                    onCreateEmptyEntity={ops.handleCreateEmptyEntity}
                    onDeleteEntity={ops.handleDeleteEntity}
                    onDeleteComponent={ops.handleDeleteComponent}
                    onToggleHidden={selection.toggleHidden}
                    onDropComponent={ops.handleAddComponentToEntity}
                    onDropPrefab={(ref, parent) => placePrefab(ref, { parent, point: null })}
                    onMoveEntity={ops.handleMoveEntity}
                    onEnterChild={ops.handleEnterChild}
                    onCopyEntity={ops.handleCopyEntity}
                    onPasteEntity={ops.handlePasteEntity}
                    onDuplicateEntity={ops.handleDuplicateEntity}
                    hasClipboard={ops.hasClipboard}
                    referenceProblems={referenceProblems}
                    onSelectEnvironment={() => {
                        selection.selectEntity(null);
                        mobile.closeLeft();
                        mobile.openRight();
                    }}
                />
            </DockSlot>

            <div className={css({ gridArea: 'center', minH: 0, minW: 0 })}>
                <EditorStage
                    definition={definition}
                    flatNodes={flatNodes}
                    selectedPath={selection.selectedPath}
                    hiddenPathKeys={selection.hiddenPaths}
                    hiddenRootIndices={selection.hiddenRootIndices}
                    snapStep={mobile.snapEnabled ? SNAP_STEP : 0}
                    rootRef={stageRoot}
                    onSelect={selection.selectEntity}
                    onPatchTransform={ops.patchEntityTransform}
                    onDropComponent={ops.handleAddComponentToEntity}
                    onDropComponentAt={ops.handleCreateEntityAt}
                    onDropPrefab={(ref, point) => placePrefab(ref, { parent: null, point })}
                    camera={camera}
                />
            </div>

            <DockSlot
                area="right"
                mobileVisible={mobile.rightOpen}
                mobileTitle="設定"
                onMobileClose={mobile.closeRight}
            >
                {selectedEntity && selection.selectedPath ? (
                    <>
                        <PrefabControls
                            key={selectedEntity.id}
                            entity={selectedEntity}
                            packages={packages}
                            entities={definition.spec.initialEntities}
                            onChange={(next) => {
                                const path = selection.selectedPath;
                                if (path) updateEntities((prev) => updateEntityAt(prev, path, () => next));
                            }}
                        />
                        <EntityInspector
                            entity={selectedEntity}
                            initiallyExpandedComponentIndex={selection.selectedComponentIndex}
                            availableKinds={kinds}
                            allEntities={definition.spec.initialEntities}
                            referenceProblems={referenceProblems.get(selectedEntity.id) ?? []}
                            isChild={selection.selectedPath.length > 1}
                            worldSize={mobile.snapEnabled ? definition.spec.environment?.worldSize : undefined}
                            onChange={(updater) => {
                                const path = selection.selectedPath;
                                if (path) updateEntities((prev) => updateEntityAt(prev, path, updater));
                            }}
                            onAddComponent={(type) => {
                                const path = selection.selectedPath;
                                if (path) ops.handleAddComponentToEntity(path, type);
                            }}
                            onDeleteComponent={(ci) => {
                                const path = selection.selectedPath;
                                if (path) ops.handleDeleteComponent(path, ci);
                            }}
                            onDeleteEntity={() => {
                                const path = selection.selectedPath;
                                if (path) ops.handleDeleteEntity(path);
                            }}
                            onRenameEntity={ops.handleRenameEntity}
                            onSetName={ops.handleSetEntityName}
                        />
                    </>
                ) : (
                    <EnvironmentInspector
                        environment={definition.spec.environment}
                        onPatch={(patch) =>
                            setDefinition((prev) => ({
                                ...prev,
                                spec: {
                                    ...prev.spec,
                                    environment: { ...DEFAULT_ENVIRONMENT, ...prev.spec.environment, ...patch },
                                },
                            }))
                        }
                    />
                )}
            </DockSlot>

            <DockSlot area="bottom" mobileVisible={true}>
                <BottomDockTabs active={bottomTab} onChange={setBottomTab} counts={consoleCount} />
                {bottomTab === 'console' ? (
                    <ConsolePanel entries={consoleEntries} onClear={appConsole.clear} />
                ) : (
                    <EditorAssets
                        kinds={kinds}
                        loading={kindsLoading}
                        dependencies={definition.spec.dependencies ?? []}
                        packages={packages}
                        onAddPrefab={(pkg, name) =>
                            placePrefab({ modId: pkg.entry.id, name }, { parent: null, point: null })
                        }
                    />
                )}
                {bottomTab !== 'console' && latestEntry && (
                    <ConsoleStatusBar entry={latestEntry} onOpen={showConsole} />
                )}
            </DockSlot>

            {!mobile.leftOpen && <MobileLeftHandle onClick={mobile.openLeft} />}
            {!mobile.rightOpen && <MobileRightHandle onClick={mobile.openRight} />}

            <Modal
                open={modals.open}
                onClose={handleCloseControlPanel}
                title="コントロールパネル"
                width="960px"
                height="calc(100vh - 32px)"
                footer={
                    <PublishPanel
                        isEdit={isEdit}
                        dirty={dirty}
                        saving={editorApi.saving}
                        checks={checks}
                        failure={editorApi.failure}
                        onGoTo={goToCheck}
                        onShowConsole={showConsole}
                        onCreateInstance={editorApi.createInstance}
                        onSaveDraft={handleSave}
                        onPublish={() => void publish()}
                        visibility={visibility}
                        published={publishState.published}
                        onVisibilityChange={(next) => void changeVisibility(next)}
                    />
                }
            >
                <ControlPanelTabs active={modals.activeTab} onChange={modals.switchTab} />
                {modals.activeTab === 'info' && (
                    <WorldInfoForm definition={definition} onChange={setDefinition} onShootThumbnail={startShooting} />
                )}
                {modals.activeTab === 'mods' && (
                    <>
                        {packagesError && <p role="alert">{packagesError}</p>}
                        <ModManager
                            dependencies={definition.spec.dependencies ?? []}
                            lock={definition.spec.lock}
                            requires={definition.spec.requires}
                            entities={definition.spec.initialEntities}
                            initialQuery={new URLSearchParams(window.location.search).get('addMod') ?? ''}
                            onCommit={({ dependencies, lock, requires }) =>
                                setDefinition((prev) => ({
                                    ...prev,
                                    spec: {
                                        ...prev.spec,
                                        dependencies,
                                        ...(lock ? { lock } : {}),
                                        ...(requires ? { requires } : {}),
                                    },
                                }))
                            }
                        />
                    </>
                )}
                {modals.activeTab === 'yaml' && (
                    <YamlEditorForm
                        yamlText={modals.yamlText}
                        yamlDirty={!!modals.yamlError}
                        onChange={modals.changeYamlText}
                        onFileUpload={modals.uploadYamlFile}
                    />
                )}

                {isEdit && (
                    <div className={css({ mt: '4' })}>
                        <PanelSection title="Danger Zone" defaultOpen={false}>
                            <p className={css({ fontSize: '13px', color: 'textMuted' })}>
                                このワールドを削除します。この操作は取り消せません。
                            </p>
                            <button
                                type="button"
                                onClick={editorApi.remove}
                                disabled={editorApi.saving}
                                className={css({
                                    alignSelf: 'flex-start',
                                    padding: '8px 16px',
                                    bg: 'errorBg',
                                    color: 'errorText',
                                    border: '1px solid',
                                    borderColor: 'errorLight',
                                    borderRadius: '8px',
                                    fontSize: '13px',
                                    fontWeight: '600',
                                    cursor: 'pointer',
                                    _disabled: { opacity: 0.5, cursor: 'not-allowed' },
                                    _hover: { opacity: 0.9 },
                                })}
                            >
                                このワールドを削除
                            </button>
                        </PanelSection>
                    </div>
                )}
            </Modal>

            <Modal
                open={leaveConfirmOpen}
                onClose={() => setLeaveConfirmOpen(false)}
                title="未保存の変更があります"
                width="440px"
                footer={
                    <div className={css({ display: 'flex', flexWrap: 'wrap', gap: '8px', width: '100%' })}>
                        <button
                            type="button"
                            onClick={() => setLeaveConfirmOpen(false)}
                            className={editorButton({ intent: 'secondary' })}
                        >
                            キャンセル
                        </button>
                        <div className={css({ marginLeft: 'auto', display: 'flex', gap: '8px' })}>
                            <button
                                type="button"
                                onClick={handleDiscardAndLeave}
                                className={editorButton({ intent: 'danger' })}
                            >
                                破棄して戻る
                            </button>
                            <button
                                type="button"
                                onClick={handleSaveAndLeave}
                                className={editorButton({ intent: 'primary' })}
                            >
                                {isEdit ? '下書き保存して戻る' : '下書きとして作成'}
                            </button>
                        </div>
                    </div>
                }
            >
                <p className={css({ fontSize: '14px', color: 'textMuted', lineHeight: '1.6' })}>
                    変更が保存されていません。保存せずに戻ると変更が失われます。
                </p>
            </Modal>
            {/* 他のモーダル（コントロールパネル等）から保存しても最前面に出るよう最後に描画する */}
            {publishSetup.pending && <PublishSetupDialog {...publishSetup.pending} />}
        </div>
    );
}

function CenteredMessage({ text, children }: { text: string; children?: React.ReactNode }) {
    return (
        <div
            className={css({
                minH: '100vh',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '4',
                px: '6',
                color: 'textMuted',
                textAlign: 'center',
            })}
        >
            <p className={css({ maxW: '480px', lineHeight: '1.7' })}>{text}</p>
            {children}
        </div>
    );
}
