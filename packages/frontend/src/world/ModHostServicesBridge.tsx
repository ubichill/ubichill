import { ModHostServicesProvider } from '@ubichill/react';
import type React from 'react';
import { useMemo } from 'react';
import { useFeedReader } from './feedContext';
import { createInstanceTravel } from './instanceTravel';
import { usePortalLookup, usePortalNavigation } from './portalNavigation';

/**
 * mod の `Ubi.feed`・`Ubi.portal` を、この画面のフィードの読む口・移り方につなぐ。mod を動かす所（WorldStage・エディタのプレビュー）に置く。
 * 読む口・移り方が渡されていない画面（world.html・エディタの移る方）では、mod に「この画面では使えない」と返る。
 */
export const ModHostServicesBridge: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const readFeed = useFeedReader();
    const navigate = usePortalNavigation();
    const lookup = usePortalLookup();
    const travel = useMemo(() => (navigate ? createInstanceTravel(navigate, lookup) : null), [navigate, lookup]);
    return (
        <ModHostServicesProvider readFeed={readFeed} travel={travel}>
            {children}
        </ModHostServicesProvider>
    );
};
