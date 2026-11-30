/**
 * WorldView — ワールドを動かす画面の本体。SNS のインスタンス画面と `world.html` が共通で使う。
 *
 * 入室の流れ（インスタンスの取得 → 作者を確認できないワールドの確認 → world:join）、ロード画面、
 * mod の取得と確認（ModRegistry）、描画（WorldStage）、カーソル、サーバーからの知らせをまとめる。
 * SNS に固有のもの（認証・ホームへの導線・HUD）は持たず、props で受け取る。
 */
import { useSocket, useWorld, WorkerLoadingProvider } from '@ubichill/react';
import { checkWorldCompatibility, type Instance, type ModLock } from '@ubichill/shared';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { appConsole, logConsole } from '../lib/console/consoleStore';
import { CursorLayer } from './cursor/CursorLayer';
import { acceptEntry, hasAcceptedEntry, unverifiedEntryKey, unverifiedEntryMessage } from './entryGate';
import { CurrentInstanceProvider, type FeedReader, FeedReaderProvider } from './feedContext';
import { InstanceLoadingScreen } from './InstanceLoadingScreen';
import { type InstanceFailure, InstanceNotFoundError } from './instanceFailure';
import { type LoadingLook, loadingLook } from './loadingLook';
import { ModRegistryProvider } from './ModRegistryContext';
import type { ModSource } from './modSource';
import {
    type PortalLookup,
    PortalLookupProvider,
    type PortalNavigate,
    PortalNavigationProvider,
} from './portalNavigation';
import { ServerNoticeToasts } from './ServerNoticeToasts';
import { useInstanceLoading } from './useInstanceLoading';
import { useUnknownCoreNotice } from './useUnknownCoreNotice';
import { WorldStage } from './WorldStage';
import { type RemixWorld, WorldRemixProvider } from './worldRemix';

export const ENTRY_DECLINED_MESSAGE = '作者を確認できないワールドのため、入室を取りやめました';

export interface WorldViewProps {
    instanceId: string;
    /** 入室時の表示名。 */
    userName: string;
    /** インスタンスの情報（ワールドの作者の確認に使う）。SNS は backend、`world.html` は Go から取る。無ければ InstanceNotFoundError。 */
    fetchInstance: (instanceId: string) => Promise<Instance>;
    /** 作者を確認できないワールドに入るかを利用者に聞く。false なら入らない。 */
    confirmEntry: (message: string) => Promise<boolean>;
    /** mod の取得元と、未署名の mod を許すか。 */
    modSource: ModSource;
    /** ワールドの lock を差し替える（dev サーバーの世代）。無ければ Go の snapshot の lock。 */
    lock?: ModLock;
    /** 認証の確認が終わっていないか（SNS だけ）。終わるまで入室を始めない。 */
    authPending?: boolean;
    /** 入室前に自分と他人のカーソルを分ける ID（SNS のログイン中のユーザー）。 */
    selfId?: string;
    /**
     * 自分がブロックした人（SNS だけ）。ids はカーソルを出さない人、modAuthors は作った mod を実行しない作者アカウント。
     * 一覧を読み終えるまでは authPending で入室を待たせること（読む前に mod を読み込まないように）。
     */
    blocks?: { ids: ReadonlySet<string>; modAuthors: ReadonlySet<string> };
    /** ロード画面に出すワールドの見た目。 */
    preview?: { displayName?: string; thumbnail?: string };
    /** 失敗したとき・入室を断ったときの導線。 */
    recovery: { label: string; run: () => void };
    /** 読み込みの失敗が確定したとき（SNS はしばらくしてホームへ戻す）。 */
    onFailed?: (failure: InstanceFailure) => void;
    /** 部屋に入れたとき（入るたびに 1 回）。 */
    onEntered?: () => void;
    /**
     * 引いた部屋の ID が instanceId と違ったとき（自分のドメインを付けた住所で来た）。正しい ID へ移るなら true を返し、
     * ここでは入らない（SNS がその ID のページへ置き換える）。
     */
    onInstanceId?: (instanceId: string) => boolean;
    /** ポータル（core:portal）を押したときの移り方（SNS だけ）。無ければポータルは押せない。 */
    onPortal?: PortalNavigate;
    /** ポータルに出す行き先のワールドを引く（SNS だけ）。無ければポータルは名前と印だけ。 */
    portalLookup?: PortalLookup;
    /** リミックス（core:remix）を押したときの動き（SNS だけ）。無ければリミックスは押せない。 */
    onRemix?: RemixWorld;
    /** フィードを読む口（SNS だけ）。無ければフィードを行き先にしたポータル・mod の Ubi.feed は読めない。 */
    feedReader?: FeedReader;
    /** 入室できたあとに重ねる UI（HUD など）。 */
    children?: ReactNode;
}

export function WorldView({
    instanceId,
    userName,
    fetchInstance,
    confirmEntry,
    modSource,
    lock,
    authPending = false,
    selfId,
    blocks,
    preview,
    recovery,
    onFailed,
    onEntered,
    onInstanceId,
    onPortal,
    portalLookup,
    onRemix,
    feedReader,
    children,
}: WorldViewProps) {
    const { isConnected, isConnecting, error, sessionReplaced, currentUser, joinWorld, leaveWorld } = useSocket();
    const { resetWorld, modLock } = useWorld();
    useUnknownCoreNotice();

    const joinedIdRef = useRef<string | null>(null);
    const attemptRef = useRef<symbol | null>(null);
    const leaveWorldRef = useRef(leaveWorld);
    leaveWorldRef.current = leaveWorld;

    // インスタンスの取得・作者の確認など、Socket 以外で起きる失敗
    const [loadError, setLoadError] = useState<{ message: string; gone: boolean } | null>(null);
    // 部屋を引いて分かったワールドの見た目（ロード画面に、mod より先に出す）
    const [fetchedLook, setFetchedLook] = useState<{ instanceId: string; look: LoadingLook } | null>(null);
    const look = loadingLook(preview, fetchedLook?.instanceId === instanceId ? fetchedLook.look : null);
    // mod の取得 / Worker 起動の進捗（各 Provider から通知される）
    const [mods, setMods] = useState({ completed: 0, total: 0 });
    const [workers, setWorkers] = useState({ ready: 0, total: 0 });

    useEffect(() => {
        return () => {
            // 確認待ちの入室処理があれば打ち切る（stillTarget が false になる）
            joinedIdRef.current = null;
            attemptRef.current = null;
            leaveWorldRef.current();
            resetWorld();
        };
    }, [resetWorld]);

    useEffect(() => {
        if (authPending) return;
        if (joinedIdRef.current === instanceId) return;

        // 対象 id と試みの印を同期的に確保する。以降の await 中に別 id へ移動・アンマウントされたら
        // 印が変わるので、それを見て古い入室処理を打ち切る（確認待ちでも二重入室しない）。id ではなく印で比べるのは、
        // StrictMode では同じ id の試みが 2 つでき、id では古い方を見分けられないため。
        const previousId = joinedIdRef.current;
        joinedIdRef.current = instanceId;
        const attempt = Symbol(instanceId);
        attemptRef.current = attempt;
        const stillTarget = () => attemptRef.current === attempt;
        // コンソールは部屋ごと。前の部屋で読み込めなかった mod の記録（と、その再試行）を持ち越さない
        appConsole.clear();

        const connect = async () => {
            // 前のインスタンスからの退出完了を待ってから join する
            if (previousId) {
                await leaveWorldRef.current();
                resetWorld();
            }
            if (!stillTarget()) return;

            // 作者署名を検証できないワールドは、入室（= mod 実行）前に本人の確認を取る。
            // 取得できなければ署名の有無を確認できないので参加しない（確認を飛ばして入らない）。
            const fetched = await fetchInstance(instanceId).then(
                (instance) => ({ instance }),
                (e: unknown) => ({
                    error: e instanceof Error ? e.message : String(e),
                    gone: e instanceof InstanceNotFoundError,
                }),
            );
            if (!stillTarget()) return;
            if (!('instance' in fetched)) {
                joinedIdRef.current = null;
                setLoadError({ message: `入室できません: ${fetched.error}`, gone: fetched.gone });
                return;
            }
            if (fetched.instance.id !== instanceId && onInstanceId?.(fetched.instance.id)) return;
            const { displayName, thumbnail } = fetched.instance.world;
            setFetchedLook({ instanceId, look: { displayName, thumbnail } });
            const entryKey = unverifiedEntryKey(fetched.instance.world);
            if (entryKey && !hasAcceptedEntry(sessionStorage, entryKey)) {
                const accepted = await confirmEntry(unverifiedEntryMessage(fetched.instance.world));
                if (!stillTarget()) return;
                if (!accepted) {
                    joinedIdRef.current = null;
                    setLoadError({ message: ENTRY_DECLINED_MESSAGE, gone: false });
                    return;
                }
                acceptEntry(sessionStorage, entryKey);
            }
            if (!stillTarget()) return;
            setLoadError(null);
            // 新しい ubichill で作られたワールドも入れる。動かない部分があり得ることをコンソールに残す
            const compatibility = checkWorldCompatibility(fetched.instance.world.requires);
            if (compatibility.level !== 'ok')
                logConsole({ level: 'warning', source: 'ワールド', message: compatibility.message });

            // ワールドの中身はサーバー（Go）が snapshot で配る。クライアントは ID だけを渡す。
            joinWorld(userName, instanceId, (message) => {
                console.error('[WorldView] world:join failed:', message);
            });
        };
        void connect();
    }, [authPending, instanceId, userName, fetchInstance, confirmEntry, joinWorld, resetWorld, onInstanceId]);

    const loading = useInstanceLoading({
        instanceId,
        isAuthPending: authPending,
        isConnected,
        isConnecting,
        isJoined: currentUser != null,
        error: error ?? loadError?.message ?? null,
        mods,
        workers,
    });

    const gone = !error && loadError?.gone === true;
    useEffect(() => {
        if (loading.failed && loading.failureMessage)
            onFailed?.({ message: loading.failureMessage, replaced: sessionReplaced, gone });
    }, [loading.failed, loading.failureMessage, sessionReplaced, gone, onFailed]);

    const onEnteredRef = useRef(onEntered);
    onEnteredRef.current = onEntered;
    // 入ったかの切り替わりだけを見る（部屋を移った直後の描画には前の部屋の currentUser が残っている。
    // いったん退出で null になってから入り直すので、それで 1 回）
    const entered = currentUser != null;
    useEffect(() => {
        if (entered) onEnteredRef.current?.();
    }, [entered]);

    return (
        <>
            {loading.showScreen && (
                <InstanceLoadingScreen
                    worldName={look.displayName}
                    thumbnail={look.thumbnail}
                    progress={loading.progress}
                    stages={loading.stages}
                    fadingOut={loading.fadingOut}
                    failed={loading.failed}
                    failureMessage={loading.failureMessage}
                    recoveryLabel={recovery.label}
                    onRecover={recovery.run}
                />
            )}
            {!loading.failed && currentUser != null && (
                <main>
                    <ModRegistryProvider
                        key={instanceId}
                        onStatusChange={setMods}
                        lock={lock ?? modLock}
                        source={modSource}
                        blockedAuthors={blocks?.modAuthors}
                    >
                        <WorkerLoadingProvider onStatusChange={setWorkers}>
                            <PortalNavigationProvider value={onPortal ?? null}>
                                <PortalLookupProvider value={portalLookup ?? null}>
                                    <FeedReaderProvider value={feedReader ?? null}>
                                        <WorldRemixProvider value={onRemix ?? null}>
                                            <CurrentInstanceProvider value={instanceId}>
                                                <WorldStage />
                                            </CurrentInstanceProvider>
                                        </WorldRemixProvider>
                                    </FeedReaderProvider>
                                </PortalLookupProvider>
                            </PortalNavigationProvider>
                        </WorkerLoadingProvider>
                    </ModRegistryProvider>
                    {children}
                </main>
            )}
            <CursorLayer fallbackSelfId={selfId} hiddenUserIds={blocks?.ids} />
            <ServerNoticeToasts />
        </>
    );
}
