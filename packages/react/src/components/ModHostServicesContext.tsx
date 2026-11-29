/**
 * mod の `Ubi.feed`（本体が配るフィードを読む）と `Ubi.portal`（ほかのインスタンスへ移るかを尋ねる）を処理する手段を、
 * Host アプリから受け取る。読み方・移り方（API・確かめる画面・画面の移り方）はアプリ固有なので、このパッケージは知らない
 * （ServiceTokenProvider と同じ形）。Provider が無い画面（world.html）・渡さなかった口は、mod に「この画面では使えない」と返す。
 */
import type React from 'react';
import { createContext, useContext, useMemo, useState } from 'react';
import type { ReadFeed } from '../lib/modFeed';
import { createPortalGate, type PortalGate, type TravelToInstance } from '../lib/modPortal';

export interface ModHostServices {
    readFeed: ReadFeed | null;
    travel: TravelToInstance | null;
    /** 確かめる画面を続けて出させないための門。Provider（= ページ）で 1 つを、どの mod でも共有する */
    portalGate: PortalGate;
}

const ModHostServicesContext = createContext<ModHostServices | null>(null);

export const ModHostServicesProvider: React.FC<{
    readFeed: ReadFeed | null;
    travel: TravelToInstance | null;
    children: React.ReactNode;
}> = ({ readFeed, travel, children }) => {
    const [portalGate] = useState(() => createPortalGate());
    const value = useMemo(() => ({ readFeed, travel, portalGate }), [readFeed, travel, portalGate]);
    return <ModHostServicesContext.Provider value={value}>{children}</ModHostServicesContext.Provider>;
};

export function useModHostServices(): ModHostServices | null {
    return useContext(ModHostServicesContext);
}
