/**
 * Inspector / Hierarchy / Stage で共有する選択状態。
 *
 * 持っている state:
 *   - selectedPath: 選択中の entity の path (null = 何も選択していない)
 *   - selectedComponentIndex: 選択中の component の index (null なら entity 自体)
 *
 * 隠す・見せるはエディタだけの状態を持たず、Entity の visible を書き換える（ワールドの定義に残る）。
 */
import { useCallback, useState } from 'react';
import type { EntityPath } from '../lib/entityTree';

export interface UseEntitySelectionResult {
    selectedPath: EntityPath | null;
    selectedComponentIndex: number | null;

    selectEntity: (path: EntityPath | null) => void;
    selectComponent: (componentIndex: number | null) => void;

    /** 直接 set する必要がある callback 用に露出 (entity 削除/移動時の調整など) */
    setSelectedPath: React.Dispatch<React.SetStateAction<EntityPath | null>>;
    setSelectedComponentIndex: React.Dispatch<React.SetStateAction<number | null>>;

    /** モバイル右パネル開閉用に「選択時にデフォルトで開かない」フラグを返すための副作用 */
    onSelectDidUnselect: boolean;
}

export function useEntitySelection(): UseEntitySelectionResult {
    const [selectedPath, setSelectedPath] = useState<EntityPath | null>(null);
    const [selectedComponentIndex, setSelectedComponentIndex] = useState<number | null>(null);

    const selectEntity = useCallback((path: EntityPath | null) => {
        setSelectedPath(path);
        if (path === null) setSelectedComponentIndex(null);
    }, []);

    const selectComponent = useCallback((componentIndex: number | null) => {
        setSelectedComponentIndex(componentIndex);
    }, []);

    return {
        selectedPath,
        selectedComponentIndex,
        selectEntity,
        selectComponent,
        setSelectedPath,
        setSelectedComponentIndex,
        onSelectDidUnselect: selectedPath === null,
    };
}
