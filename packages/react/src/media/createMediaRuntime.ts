/** React-independent media runtime: DOM/HLS lifecycle, state snapshots, and shared timeline. */
import { reportDiagnostic } from '@ubichill/sandbox';
import type {
    MediaError,
    MediaLoadOptions,
    MediaMetadata,
    MediaSource,
    MediaState,
    MediaTimeline,
    ModHostEvent,
    SharedStateEntry,
} from '@ubichill/shared';
import Hls from 'hls.js';
import type { ExternalUrlAccess } from '../lib/externalUrlAuthorization';
import { getSharedState, type SharedStateReply, type SharedStateSocket, updateSharedState } from '../lib/sharedState';
import type { ModWorkerHandlers } from '../useModWorker';
import { effectiveVolume, type MediaOutputStore, mediaOutput } from './mediaOutput';
import {
    estimateServerNow,
    estimateServerWriteTime,
    INITIAL_SERVER_CLOCK,
    type MediaTimelineAction,
    measureServerClock,
    mediaStateKey,
    planMediaTimelineUpdate,
    type ServerClock,
    timelineFromEntry,
    timelinePosition,
} from './mediaTimeline';
import { planTimelinePlaybackCorrection } from './timelineSync';

/** load の競合は別の人が先に読み込んだだけなので、今の値に対して決め直す（同じメディアなら書かない）。 */
const LOAD_CONFLICT_RETRIES = 2;

type ResolvedLoad = MediaLoadOptions & { targetId: string; loadId: string };

interface MediaEntry {
    video: HTMLVideoElement;
    hls: Hls | null;
    state: MediaState;
    visible: boolean;
    intendedPlaying: boolean | null;
    playbackIntentRevision: number;
    deviceControl: boolean;
    ready: boolean;
    destroyed: boolean;
    cleanupListeners: (() => void) | null;
    serverClock: ServerClock;
    /** このメディアのキーの最新の共有状態（別のメディアの値でも revision を知るために持つ）。 */
    sharedEntry: SharedStateEntry | null;
    timelineQueue: Promise<void>;
    /** mod が決めた音量（全体の音量を掛ける前）。 */
    requestedVolume: number;
}

interface PendingMedia {
    load?: ResolvedLoad;
    play?: boolean;
    seek?: number;
    volume?: number;
    visible?: boolean;
    deviceControl?: boolean;
}

export type MediaHandlers = Pick<
    ModWorkerHandlers,
    | 'onMediaLoad'
    | 'onMediaPlay'
    | 'onMediaPause'
    | 'onMediaSeek'
    | 'onMediaSetVolume'
    | 'onMediaDestroy'
    | 'onMediaSetVisible'
    | 'onMediaSetDeviceControl'
>;

/** メディアが使う接続の一部（InstanceSocket が満たす）。 */
export type MediaSocket = SharedStateSocket & { readonly connected: boolean };

export interface CreateMediaRuntimeOptions {
    definitionId: string;
    syncScopeId: string;
    modId: string;
    /** 許可の対象（作者＋mod の ID）。拒否トーストの「許可」が記録する先。 */
    permissionSubject: string;
    mediaVisibility: Map<string, boolean>;
    getSocket: () => MediaSocket | null;
    authorizeUrl: (url: string) => Promise<ExternalUrlAccess>;
    sendEvent: (event: ModHostEvent) => void;
    /** 全体の音量・ミュート。省略時は host 全体の {@link mediaOutput}。 */
    output?: MediaOutputStore;
}

export interface MediaRuntime {
    getVideoRef: (targetId: string) => (el: HTMLVideoElement | null) => void;
    mediaHandlers: MediaHandlers;
    acceptSharedState: (entry: SharedStateEntry) => void;
    refreshTimelines: () => void;
    tick: () => void;
    destroy: () => void;
}

function durationOf(video: HTMLVideoElement): number | null {
    return Number.isFinite(video.duration) && video.duration >= 0 ? video.duration : null;
}

function rangesOf(ranges: TimeRanges): Array<{ start: number; end: number }> {
    const result: Array<{ start: number; end: number }> = [];
    for (let index = 0; index < ranges.length; index++) {
        result.push({ start: ranges.start(index), end: ranges.end(index) });
    }
    return result;
}

function metadataOf(video: HTMLVideoElement): MediaMetadata {
    const duration = durationOf(video);
    return {
        duration,
        videoWidth: video.videoWidth,
        videoHeight: video.videoHeight,
        isLive: duration === null,
        seekable: rangesOf(video.seekable),
    };
}

function initialState(targetId: string): MediaState {
    return {
        targetId,
        loadId: null,
        source: null,
        presentation: 'video',
        sync: 'local',
        status: 'idle',
        currentTime: 0,
        timelineTime: null,
        duration: null,
        playbackRate: 1,
        volume: 1,
        muted: false,
        isLive: false,
        seekable: [],
        buffered: [],
        error: null,
        timeline: null,
        observedAt: Date.now(),
    };
}

function domMediaError(video: HTMLVideoElement): MediaError {
    const code = video.error?.code;
    const names: Record<number, string> = {
        1: 'aborted',
        2: 'network',
        3: 'decode',
        4: 'source_not_supported',
    };
    return {
        code: code ? (names[code] ?? `dom_${code}`) : 'unknown',
        message: video.error?.message ?? 'Unknown media error',
        fatal: true,
    };
}

export function createMediaRuntime({
    definitionId,
    syncScopeId,
    modId,
    permissionSubject,
    mediaVisibility,
    getSocket,
    authorizeUrl,
    sendEvent,
    output = mediaOutput,
}: CreateMediaRuntimeOptions): MediaRuntime {
    const mediaEntries = new Map<string, MediaEntry>();
    const pending = new Map<string, PendingMedia>();
    const stableRefCallbacks = new Map<string, (el: HTMLVideoElement | null) => void>();
    const loadRevisions = new Map<string, number>();
    const authorizingLoads = new Map<string, number>();

    const sessionIdFor = (targetId: string): string => `${definitionId}:${syncScopeId}:${targetId}`;

    const timelineTime = (entry: MediaEntry, now = Date.now()): number | null => {
        const timeline = entry.state.timeline;
        return timeline ? timelinePosition(timeline, estimateServerNow(entry.serverClock, now)) : null;
    };

    const emitState = (entry: MediaEntry, patch: Partial<MediaState> = {}): void => {
        if (entry.destroyed) return;
        const { video } = entry;
        const next: MediaState = {
            ...entry.state,
            ...patch,
            currentTime: Number.isFinite(video.currentTime) ? video.currentTime : entry.state.currentTime,
            duration: Object.hasOwn(patch, 'duration')
                ? (patch.duration ?? null)
                : (durationOf(video) ?? entry.state.duration),
            playbackRate: video.playbackRate,
            volume: entry.requestedVolume,
            muted: video.muted,
            seekable: rangesOf(video.seekable),
            buffered: rangesOf(video.buffered),
            observedAt: Date.now(),
        };
        next.isLive = next.duration === null && video.readyState >= HTMLMediaElement.HAVE_METADATA;
        entry.state = next;
        next.timelineTime = timelineTime(entry, next.observedAt);
        sendEvent({ type: 'EVT_MEDIA_STATE', payload: { ...next } });
    };

    const emitError = (entry: MediaEntry, error: MediaError): void => {
        emitState(entry, { status: 'error', error });
        sendEvent({
            type: 'EVT_MEDIA_ERROR',
            payload: {
                targetId: entry.state.targetId,
                loadId: entry.state.loadId ?? undefined,
                message: error.message,
                error,
            },
        });
    };

    const syncMediaSessionPlaybackState = (entry: MediaEntry): void => {
        const mediaSession = typeof navigator !== 'undefined' ? navigator.mediaSession : undefined;
        if (!mediaSession || !entry.deviceControl) return;
        mediaSession.playbackState = entry.intendedPlaying === true ? 'playing' : 'paused';
    };

    const applyDeviceControl = (entry: MediaEntry, enabled: boolean): void => {
        entry.deviceControl = enabled;
        syncMediaSessionPlaybackState(entry);
        if (enabled) {
            entry.video.removeAttribute('disableremoteplayback');
            entry.video.removeAttribute('controlsList');
        } else {
            entry.video.setAttribute('disableremoteplayback', '');
            entry.video.setAttribute('controlsList', 'nodownload noplaybackrate noremoteplayback');
        }
        entry.video.disablePictureInPicture = !enabled;
        const mediaSession = typeof navigator !== 'undefined' ? navigator.mediaSession : undefined;
        if (!mediaSession) return;
        const handler = enabled ? null : () => undefined;
        for (const action of ['play', 'pause', 'stop', 'previoustrack', 'nexttrack'] as MediaSessionAction[]) {
            try {
                mediaSession.setActionHandler(action, handler);
            } catch {
                // Browser support differs by action.
            }
        }
    };

    const applyPlay = (entry: MediaEntry): void => {
        const intentRevision = ++entry.playbackIntentRevision;
        entry.intendedPlaying = true;
        syncMediaSessionPlaybackState(entry);
        emitState(entry, {
            status: entry.video.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA ? 'playing' : 'buffering',
            error: null,
        });
        void entry.video.play().catch((cause: unknown) => {
            // play() は、その Promise が未解決の間に pause()/load() が呼ばれると reject する。
            // それは現在の再生意図に対する失敗ではないため media:error に昇格しない。
            if (entry.destroyed || entry.intendedPlaying !== true || entry.playbackIntentRevision !== intentRevision) {
                return;
            }
            emitError(entry, {
                code: 'play_rejected',
                message: cause instanceof Error ? cause.message : '再生を開始できません',
                fatal: false,
            });
        });
    };

    const applyPause = (entry: MediaEntry): void => {
        entry.playbackIntentRevision++;
        entry.intendedPlaying = false;
        syncMediaSessionPlaybackState(entry);
        entry.video.pause();
        if (!entry.video.ended) emitState(entry, { status: 'paused' });
    };

    const applySeek = (entry: MediaEntry, time: number): void => {
        if (!Number.isFinite(time) || time < 0 || entry.state.isLive) return;
        entry.video.currentTime = entry.state.duration === null ? time : Math.min(entry.state.duration, time);
    };

    const reconcileTimelinePlayback = (entry: MediaEntry): void => {
        const timeline = entry.state.timeline;
        if (!entry.ready || !timeline || entry.state.isLive) return;
        const expected = timelineTime(entry);
        if (expected === null) return;
        const correction = planTimelinePlaybackCorrection(
            timeline.phase,
            expected,
            entry.video.currentTime,
            timeline.playbackRate,
        );
        if (correction.seekTime !== null) applySeek(entry, correction.seekTime);
        if (Math.abs(entry.video.playbackRate - correction.playbackRate) >= 0.001) {
            entry.video.playbackRate = correction.playbackRate;
        }
    };

    const acceptTimeline = (entry: MediaEntry, timeline: MediaTimeline): void => {
        if (entry.state.sync !== 'shared') return;
        const mediaId = entry.state.source?.id ?? entry.state.source?.url;
        if (!mediaId || timeline.mediaId !== mediaId) return;
        entry.state = { ...entry.state, timeline };
        if (entry.ready) {
            if (timeline.phase === 'playing') applyPlay(entry);
            else applyPause(entry);
            reconcileTimelinePlayback(entry);
        }
        emitState(entry, timeline.phase === 'ended' ? { status: 'ended' } : {});
    };

    /**
     * authoritative は取得の応答。同じ接続の応答と通知はサーバーの処理順に届くので、取得の結果は revision が
     * 小さくても今の値として受け入れる（部屋が作り直されて revision が戻ったときに古い値に固まらないため）。
     */
    const acceptSharedEntry = (entry: MediaEntry, shared: SharedStateEntry | null, authoritative: boolean): void => {
        const sessionId = sessionIdFor(entry.state.targetId);
        if (shared && shared.key !== mediaStateKey(sessionId)) return;
        if (!authoritative && (!shared || (entry.sharedEntry && shared.revision <= entry.sharedEntry.revision))) return;
        entry.sharedEntry = shared;
        const timeline = timelineFromEntry(sessionId, shared);
        if (timeline) acceptTimeline(entry, timeline);
    };

    const acceptReply = (entry: MediaEntry, reply: SharedStateReply | null, authoritative: boolean): void => {
        if (!reply || entry.destroyed) return;
        const { result } = reply;
        if (result.serverTime !== undefined) {
            entry.serverClock = measureServerClock(reply.sentAt, reply.receivedAt, result.serverTime);
        }
        if (result.success) acceptSharedEntry(entry, result.entry, authoritative);
        else if (result.code === 'conflict' && result.entry !== undefined) acceptSharedEntry(entry, result.entry, true);
    };

    const enqueue = (entry: MediaEntry, task: () => Promise<void>): void => {
        entry.timelineQueue = entry.timelineQueue.then(task).catch(() => undefined);
    };

    const writeTimeline = async (entry: MediaEntry, action: MediaTimelineAction, retries: number): Promise<void> => {
        const socket = getSocket();
        if (!socket?.connected || entry.destroyed) return;
        const sessionId = sessionIdFor(entry.state.targetId);
        const plan = planMediaTimelineUpdate(
            sessionId,
            entry.sharedEntry,
            action,
            estimateServerWriteTime(entry.serverClock, Date.now()),
        );
        if (plan.kind !== 'write') return;
        const reply = await updateSharedState(socket, {
            key: mediaStateKey(sessionId),
            value: plan.value,
            expectedRevision: plan.expectedRevision,
        });
        acceptReply(entry, reply, false);
        const conflicted = reply !== null && !reply.result.success && reply.result.code === 'conflict';
        if (conflicted && action.action === 'load' && retries > 0) await writeTimeline(entry, action, retries - 1);
    };

    const publishTimeline = (
        entry: MediaEntry,
        action: MediaTimelineAction['action'],
        extra: Partial<Omit<MediaTimelineAction, 'action' | 'mediaId'>> = {},
    ): void => {
        if (entry.state.sync !== 'shared' || !entry.state.source) return;
        const mediaId = entry.state.source.id ?? entry.state.source.url;
        enqueue(entry, () => writeTimeline(entry, { mediaId, action, ...extra }, LOAD_CONFLICT_RETRIES));
    };

    const requestTimeline = (entry: MediaEntry): void => {
        if (entry.state.sync !== 'shared') return;
        enqueue(entry, async () => {
            const socket = getSocket();
            if (!socket?.connected || entry.destroyed) return;
            acceptReply(entry, await getSharedState(socket, mediaStateKey(sessionIdFor(entry.state.targetId))), true);
        });
    };
    const attachListeners = (entry: MediaEntry): void => {
        entry.cleanupListeners?.();
        const { video } = entry;
        const on = <K extends keyof HTMLMediaElementEventMap>(name: K, listener: () => void): void => {
            video.addEventListener(name, listener);
            cleanups.push(() => video.removeEventListener(name, listener));
        };
        const cleanups: Array<() => void> = [];

        on('loadedmetadata', () => {
            entry.ready = true;
            const metadata = metadataOf(video);
            emitState(entry, { status: 'ready', duration: metadata.duration, isLive: metadata.isLive, error: null });
            sendEvent({
                type: 'EVT_MEDIA_LOADED',
                payload: {
                    targetId: entry.state.targetId,
                    loadId: entry.state.loadId ?? undefined,
                    duration: metadata.duration ?? 0,
                    metadata,
                },
            });
            if (entry.state.sync === 'shared') {
                publishTimeline(entry, 'metadata', { duration: metadata.duration });
                if (entry.state.timeline) acceptTimeline(entry, entry.state.timeline);
            }
        });
        on('durationchange', () => emitState(entry));
        on('timeupdate', () => {
            emitState(entry);
            sendEvent({
                type: 'EVT_MEDIA_TIME_UPDATE',
                payload: {
                    targetId: entry.state.targetId,
                    loadId: entry.state.loadId ?? undefined,
                    currentTime: video.currentTime,
                    duration: durationOf(video) ?? 0,
                },
            });
        });
        on('playing', () => emitState(entry, { status: 'playing', error: null }));
        on('waiting', () => emitState(entry, { status: 'buffering' }));
        on('stalled', () => emitState(entry, { status: 'buffering' }));
        on('seeking', () => emitState(entry, { status: 'seeking' }));
        on('seeked', () => emitState(entry, { status: video.paused ? 'paused' : 'playing' }));
        on('volumechange', () => emitState(entry));
        on('play', () => {
            if (!entry.deviceControl && entry.intendedPlaying === false) {
                video.pause();
                return;
            }
            if (entry.deviceControl) entry.intendedPlaying = true;
            emitState(entry, { status: 'playing', error: null });
        });
        on('pause', () => {
            if (!entry.deviceControl && entry.intendedPlaying === true && !video.ended) {
                void video.play().catch(() => undefined);
                return;
            }
            if (entry.deviceControl) entry.intendedPlaying = false;
            if (!video.ended) emitState(entry, { status: 'paused' });
        });
        on('ended', () => {
            entry.intendedPlaying = false;
            emitState(entry, { status: 'ended' });
            sendEvent({
                type: 'EVT_MEDIA_ENDED',
                payload: { targetId: entry.state.targetId, loadId: entry.state.loadId ?? undefined },
            });
            publishTimeline(entry, 'ended', { position: durationOf(video) ?? video.currentTime });
        });
        on('error', () => emitError(entry, domMediaError(video)));
        entry.cleanupListeners = () => {
            for (const cleanup of cleanups) cleanup();
        };
    };

    const applyVolume = (entry: MediaEntry): void => {
        const level = output.get();
        entry.video.volume = effectiveVolume(entry.requestedVolume, level);
        entry.video.muted = level.muted;
    };

    const setRequestedVolume = (entry: MediaEntry, volume: number): void => {
        entry.requestedVolume = Math.max(0, Math.min(1, volume));
        applyVolume(entry);
    };

    const createEntry = (targetId: string, video: HTMLVideoElement): MediaEntry => {
        const entry: MediaEntry = {
            video,
            hls: null,
            state: initialState(targetId),
            visible: false,
            intendedPlaying: null,
            playbackIntentRevision: 0,
            deviceControl: false,
            ready: false,
            destroyed: false,
            cleanupListeners: null,
            serverClock: INITIAL_SERVER_CLOCK,
            sharedEntry: null,
            timelineQueue: Promise.resolve(),
            requestedVolume: 1,
        };
        applyVolume(entry);
        attachListeners(entry);
        applyDeviceControl(entry, false);
        return entry;
    };

    const applyLoad = (entry: MediaEntry, request: ResolvedLoad): void => {
        entry.ready = false;
        entry.playbackIntentRevision++;
        entry.intendedPlaying = null;
        if (entry.hls) {
            entry.hls.destroy();
            entry.hls = null;
        }
        entry.video.pause();
        entry.video.removeAttribute('src');
        entry.video.load();
        const source: MediaSource = { ...request.source };
        entry.state = {
            ...initialState(request.targetId),
            loadId: request.loadId,
            source,
            presentation: request.presentation ?? 'video',
            sync: request.sync ?? 'local',
            status: 'loading',
            volume: entry.requestedVolume,
            muted: entry.video.muted,
        };
        applyDeviceControl(entry, request.deviceControl ?? entry.state.presentation === 'audio');
        emitState(entry, { status: 'loading' });

        const useHls = source.type === 'hls' || (source.type !== 'file' && source.url.includes('.m3u8'));
        if (useHls && Hls.isSupported()) {
            const hls = new Hls({
                enableWorker: true,
                lowLatencyMode: true,
                maxBufferLength: 60,
                maxMaxBufferLength: 120,
                liveSyncDuration: 5,
                liveMaxLatencyDuration: 15,
                backBufferLength: 0,
            });
            const loadId = request.loadId;
            hls.on(Hls.Events.ERROR, (_event, data) => {
                if (!data.fatal || entry.state.loadId !== loadId) return;
                if (data.type === Hls.ErrorTypes.NETWORK_ERROR) hls.startLoad();
                else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) hls.recoverMediaError();
                else hls.destroy();
                emitError(entry, { code: `hls_${data.type}_${data.details}`, message: data.details, fatal: true });
            });
            hls.loadSource(source.url);
            hls.attachMedia(entry.video);
            entry.hls = hls;
        } else {
            entry.video.src = source.url;
            entry.video.load();
        }
        // 遅参加 client は Server snapshot を先に受け、その後 idempotent load で未作成時だけ初期化する。
        requestTimeline(entry);
        publishTimeline(entry, 'load');
    };

    const getPending = (targetId: string): PendingMedia => {
        let pendingEntry = pending.get(targetId);
        if (!pendingEntry) {
            pendingEntry = {};
            pending.set(targetId, pendingEntry);
        }
        return pendingEntry;
    };

    const drainPending = (targetId: string): void => {
        const pendingEntry = pending.get(targetId);
        const entry = mediaEntries.get(targetId);
        if (!pendingEntry || !entry) return;
        pending.delete(targetId);
        if (pendingEntry.load) applyLoad(entry, pendingEntry.load);
        if (pendingEntry.seek !== undefined) applySeek(entry, pendingEntry.seek);
        if (pendingEntry.volume !== undefined) setRequestedVolume(entry, pendingEntry.volume);
        if (pendingEntry.visible !== undefined) {
            entry.visible = pendingEntry.visible;
            entry.video.style.display = pendingEntry.visible ? 'block' : 'none';
            mediaVisibility.set(targetId, pendingEntry.visible);
        }
        if (pendingEntry.deviceControl !== undefined) applyDeviceControl(entry, pendingEntry.deviceControl);
        if (pendingEntry.play === true) applyPlay(entry);
        else if (pendingEntry.play === false) applyPause(entry);
    };

    const destroyEntry = (entry: MediaEntry): void => {
        entry.destroyed = true;
        entry.playbackIntentRevision++;
        entry.cleanupListeners?.();
        entry.cleanupListeners = null;
        entry.hls?.destroy();
        entry.hls = null;
        entry.video.pause();
        entry.video.removeAttribute('src');
        entry.video.load();
        // 見せたままにすると、空の（黒い）要素がほかの面の上に残る
        entry.visible = false;
        entry.video.style.display = 'none';
    };

    const acceptSharedState = (shared: SharedStateEntry): void => {
        for (const entry of mediaEntries.values()) acceptSharedEntry(entry, shared, false);
    };
    const tick = (): void => {
        for (const entry of mediaEntries.values()) {
            if (entry.state.timeline?.phase === 'playing') {
                reconcileTimelinePlayback(entry);
                emitState(entry);
            }
        }
    };

    const refreshTimelines = (): void => {
        for (const entry of mediaEntries.values()) requestTimeline(entry);
    };

    const getVideoRef = (targetId: string): ((el: HTMLVideoElement | null) => void) => {
        let callback = stableRefCallbacks.get(targetId);
        if (!callback) {
            callback = (element) => {
                const existing = mediaEntries.get(targetId);
                if (element) {
                    if (existing) destroyEntry(existing);
                    const entry = createEntry(targetId, element);
                    mediaEntries.set(targetId, entry);
                    // getState() が load 前から一貫して使えるよう、mount 時に idle snapshot を先行通知する。
                    emitState(entry);
                    drainPending(targetId);
                } else if (existing) {
                    destroyEntry(existing);
                    mediaEntries.delete(targetId);
                }
            };
            stableRefCallbacks.set(targetId, callback);
        }
        return callback;
    };

    const mediaHandlers: MediaHandlers = {
        onMediaLoad: async (targetId, url, mediaType, kind, options) => {
            const revision = (loadRevisions.get(targetId) ?? 0) + 1;
            loadRevisions.set(targetId, revision);
            authorizingLoads.set(targetId, revision);
            const request: ResolvedLoad = options
                ? { ...options, targetId }
                : {
                      source: { url, type: mediaType === 'video' ? 'file' : mediaType },
                      targetId,
                      presentation: kind ?? 'video',
                      sync: 'local',
                      loadId: `legacy_${targetId}_${revision}`,
                  };
            const access = await authorizeUrl(request.source.url);
            if (loadRevisions.get(targetId) !== revision) return;
            authorizingLoads.delete(targetId);
            if (!access.allowed) {
                pending.delete(targetId);
                const entry = mediaEntries.get(targetId);
                if (entry) {
                    entry.state = {
                        ...entry.state,
                        loadId: request.loadId,
                        source: request.source,
                        presentation: request.presentation ?? 'video',
                        sync: request.sync ?? 'local',
                    };
                    emitError(entry, { code: access.code, message: access.message, fatal: true });
                }
                reportDiagnostic({
                    level: 'warn',
                    modId,
                    code: access.code,
                    message: `メディアを読み込めません: ${access.message}`,
                    ...(access.domain ? { retry: { subject: permissionSubject, domain: access.domain } } : {}),
                });
                return;
            }
            getPending(targetId).load = { ...request, source: { ...request.source, url: access.url } };
            if (mediaEntries.has(targetId)) drainPending(targetId);
        },
        onMediaPlay: (targetId) => {
            const entry = mediaEntries.get(targetId);
            if (authorizingLoads.has(targetId) || !entry) {
                getPending(targetId).play = true;
                return;
            }
            applyPlay(entry);
            publishTimeline(entry, 'play');
        },
        onMediaPause: (targetId) => {
            const entry = mediaEntries.get(targetId);
            if (authorizingLoads.has(targetId) || !entry) {
                getPending(targetId).play = false;
                return;
            }
            applyPause(entry);
            publishTimeline(entry, 'pause');
        },
        onMediaSeek: (targetId, time) => {
            const entry = mediaEntries.get(targetId);
            if (authorizingLoads.has(targetId) || !entry) {
                getPending(targetId).seek = time;
                return;
            }
            applySeek(entry, time);
            publishTimeline(entry, 'seek', { position: time });
        },
        onMediaSetVolume: (targetId, volume) => {
            const entry = mediaEntries.get(targetId);
            if (authorizingLoads.has(targetId) || !entry) {
                getPending(targetId).volume = volume;
                return;
            }
            setRequestedVolume(entry, volume);
        },
        onMediaDestroy: (targetId) => {
            loadRevisions.set(targetId, (loadRevisions.get(targetId) ?? 0) + 1);
            authorizingLoads.delete(targetId);
            pending.delete(targetId);
            const entry = mediaEntries.get(targetId);
            if (!entry) return;
            emitState(entry, { status: 'idle', source: null, loadId: null, timeline: null, timelineTime: null });
            destroyEntry(entry);
            mediaVisibility.set(targetId, false);
            // 枠の <video> は付いたままなので、同じ要素で新しく始める（destroy の後の load を受けられるように）
            mediaEntries.set(targetId, createEntry(targetId, entry.video));
        },
        onMediaSetVisible: (targetId, visible) => {
            const entry = mediaEntries.get(targetId);
            // 読み込みの許可を待つ間も効かせる（保留にすると、続く destroy が捨てて見せたまま残る）
            if (!entry) {
                getPending(targetId).visible = visible;
                return;
            }
            entry.visible = visible;
            entry.video.style.display = visible ? 'block' : 'none';
            mediaVisibility.set(targetId, visible);
        },
        onMediaSetDeviceControl: (targetId, enabled) => {
            const entry = mediaEntries.get(targetId);
            if (authorizingLoads.has(targetId) || !entry) {
                getPending(targetId).deviceControl = enabled;
                return;
            }
            applyDeviceControl(entry, enabled);
        },
    };

    const unsubscribeOutput = output.subscribe(() => {
        for (const entry of mediaEntries.values()) applyVolume(entry);
    });

    const destroy = (): void => {
        unsubscribeOutput();
        for (const entry of mediaEntries.values()) destroyEntry(entry);
        mediaEntries.clear();
    };

    return { getVideoRef, mediaHandlers, acceptSharedState, refreshTimelines, tick, destroy };
}
