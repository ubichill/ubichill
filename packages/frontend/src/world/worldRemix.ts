import { createContext, useContext } from 'react';

/**
 * リミックス（core:remix）を押したときの動き。今いるワールドのコピーを、押した人の新しいワールドとして編集画面で開く。
 * SNS の画面（InstancePage）が渡す。world.html とエディタのプレビューでは渡さないので押せない。
 * 流れ（確かめる画面を含む）が終わると解決する。編集画面へ移ったら true。
 */
export type RemixWorld = () => Promise<boolean>;

const WorldRemixContext = createContext<RemixWorld | null>(null);

export const WorldRemixProvider = WorldRemixContext.Provider;

export const useWorldRemix = (): RemixWorld | null => useContext(WorldRemixContext);
