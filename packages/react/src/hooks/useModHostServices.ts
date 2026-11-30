import { useMemo, useState } from 'react';
import { useModHostServices } from '../components/ModHostServicesContext';
import { createModFeed, type ModFeedHandler } from '../lib/modFeed';
import { createModPortal, createPortalGate, type ModPortalHandler } from '../lib/modPortal';
import { modPermissionSubject, type WorkerModDefinition } from '../types';

/** Worker の Ubi.feed.read() を処理するハンドラ。Provider が無い画面では FEED_UNAVAILABLE で断る */
export function useModFeed(): ModFeedHandler {
    const readFeed = useModHostServices()?.readFeed ?? null;
    return useMemo(() => createModFeed(readFeed), [readFeed]);
}

/** Worker の Ubi.portal.open() を処理するハンドラ。待ち時間は mod（作者＋mod の ID）ごとに数える */
export function useModPortal(definition: WorkerModDefinition): ModPortalHandler {
    const services = useModHostServices();
    // Provider が無い画面では travel も無く、門は使わない（形をそろえるためだけに持つ）
    const [ownGate] = useState(createPortalGate);
    const travel = services?.travel ?? null;
    const gate = services?.portalGate ?? ownGate;
    const key = modPermissionSubject(definition);
    return useMemo(() => createModPortal({ travel, gate, key }), [travel, gate, key]);
}
