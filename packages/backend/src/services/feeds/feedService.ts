/** インスタンスの一覧につないだフィード。規則は feeds.ts。 */
import { instanceManager } from '../instances/instanceManager';
import { createFeeds } from './feeds';

export const feedService = createFeeds({
    publicInstances: () => instanceManager.listInstances({ viewerId: null }),
    now: Date.now,
});
